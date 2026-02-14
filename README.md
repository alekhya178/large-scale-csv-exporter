# Large-Scale CSV Export Service

## Setup
1. Run `docker-compose up --build`
2. Wait for the database to seed 10 million rows (approx. 3-5 mins).
3. The API will be available at `http://localhost:3000`.

## Features
- Async Streaming (Memory usage < 150MB)
- Gzip Compression
- Resumable Downloads (Accept-Ranges)
- Progress Tracking
- Filtering and Custom Formatting