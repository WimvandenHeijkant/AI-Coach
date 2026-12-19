"""Calls Garmin politely: one at a time, spaced out, backing off when asked."""

import random
import time

from garminconnect import (GarminConnectAuthenticationError, GarminConnectConnectionError,
                           GarminConnectNotFoundError, GarminConnectTooManyRequestsError)

RATE_LIMIT_WAITS = (60, 300, 900, 1800)
NO_DATA = "No data received from server"


class AuthRequired(Exception):
    """The Garmin session is gone; someone has to sign in again."""


class RateLimited(Exception):
    """Garmin keeps refusing; stop and continue in a later run."""


class Stopped(Exception):
    """The user asked to stop this run."""


class FetchError(Exception):
    """One call failed. `refused` means Garmin answered with a 4xx."""

    def __init__(self, message, refused):
        super().__init__(message)
        self.refused = refused


class Fetcher:
    def __init__(self, client, interval=1.0, sleep=time.sleep, log=print):
        self.client, self.interval, self.sleep, self.log = client, interval, sleep, log
        self.calls = 0

    def __call__(self, call, *args):
        """Return the payload, or None if Garmin has nothing."""
        for wait in (*RATE_LIMIT_WAITS, None):
            self.sleep(self.interval * random.uniform(0.8, 1.4))
            self.calls += 1
            try:
                return call(self.client, *args)
            except GarminConnectTooManyRequestsError:
                if wait is None:
                    raise RateLimited("Garmin keeps rate limiting") from None
                self.log(f"Rate limited by Garmin, waiting {wait} s")
                self.sleep(wait)
            except GarminConnectAuthenticationError as e:
                raise AuthRequired("Garmin session expired") from e
            except GarminConnectNotFoundError:
                return None
            except GarminConnectConnectionError as e:
                if NO_DATA in str(e):
                    return None
                status = getattr(getattr(e, "response", None), "status_code", None)
                refused = "client error" in str(e) or (status is not None and 400 <= status < 500)
                raise FetchError(f"HTTP {status}" if status else type(e).__name__, refused) from e
            except Exception as e:  # unexpected shape inside the library: skip this one item
                raise FetchError(type(e).__name__, True) from e
