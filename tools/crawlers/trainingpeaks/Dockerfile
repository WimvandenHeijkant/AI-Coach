FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY trainingpeaks_crawler ./trainingpeaks_crawler
RUN useradd --uid 1000 --create-home worker \
    && mkdir -p /data/tokens && chown worker /data/tokens && chmod 700 /data/tokens
USER worker
ENTRYPOINT ["python", "-m", "trainingpeaks_crawler"]
