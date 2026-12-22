FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN pip install --no-cache-dir "requests>=2.33.0,<3" && useradd --uid 1000 --no-create-home maps \
    && mkdir -p /segments4 && chown maps /segments4
COPY maps.py /app/maps.py
USER maps
ENTRYPOINT ["python", "/app/maps.py"]
