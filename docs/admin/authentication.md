# Sign-in

Sign-in is off at first, and then everyone who can open the address can see and change everything. The ports listen only on the machine itself, so that is fine until you publish it.

AI Coach works with any OpenID Connect provider. The steps below are for [Authentik](https://goauthentik.io). The app shows the same steps, with your own address filled in: turn on
**Authentication** under *Visible tabs*, in the menu at the top right.

1. Create an application with an **OAuth2/OpenID Provider**, client type **Confidential**. Redirect URI: `https://coach.example.com/api/auth/callback`, matching mode **Strict**.
2. Bind it to your own user or group. Without that, everyone in your Authentik can sign in.
3. Add to `.env`:

    ```ini
    AUTH_ENABLED=true
    OIDC_ISSUER=https://auth.example.com/application/o/ai-coach/
    OIDC_CLIENT_ID=...
    OIDC_CLIENT_SECRET=...
    PUBLIC_BASE_URL=https://coach.example.com/
    OIDC_REQUIRED_GROUP=coach
    ```

4. Run `docker compose up -d`.

`OIDC_REQUIRED_GROUP` is optional but wise: then a mistake at the provider does not let anyone in. It counts for AI assistants too.

The app refuses to start if a setting is missing or `AUTH_ENABLED` is anything but `true` or `false`. A typo therefore never opens the door; look in `docker compose logs web`.

**Locked out?** Set `AUTH_ENABLED=false` and run `docker compose up -d`. Close the outside address first.

A session lasts 12 hours. Someone you remove at the provider can stay signed in until then.
