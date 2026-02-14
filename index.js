const express = require('express');
const { Pool } = require('pg');
const QueryStream = require('pg-query-stream');
const { stringify } = require('csv-stringify');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const path = require('path');

const app = express();
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT,
});

const jobs = {}; 
const EXPORTS_DIR = path.join(__dirname, 'exports');
if (!fs.existsSync(EXPORTS_DIR)) fs.mkdirSync(EXPORTS_DIR);

// POST /exports/csv - Start Job (Requirement 4, 8, 9)
app.post('/exports/csv', (req, res) => {
  const exportId = crypto.randomUUID();
  jobs[exportId] = {
    exportId,
    status: 'pending',
    progress: { totalRows: 0, processedRows: 0, percentage: 0 },
    createdAt: new Date().toISOString()
  };

  runExport(exportId, req.query); 
  res.status(202).json({ exportId, status: 'pending' });
});

async function runExport(id, options) {
  const job = jobs[id];
  job.status = 'processing';
  const client = await pool.connect();
  const filePath = path.join(EXPORTS_DIR, `export_${id}.csv`);

  try {
    // 1. Build Query with Filters (Requirement 4)
    let queryText = 'SELECT * FROM users WHERE 1=1';
    const params = [];
    if (options.country_code) { queryText += ` AND country_code = $${params.push(options.country_code)}`; }
    if (options.subscription_tier) { queryText += ` AND subscription_tier = $${params.push(options.subscription_tier)}`; }
    if (options.min_ltv) { queryText += ` AND lifetime_value >= $${params.push(options.min_ltv)}`; }

    const countRes = await client.query(queryText.replace('SELECT *', 'SELECT COUNT(*)'), params);
    job.progress.totalRows = parseInt(countRes.rows[0].count);

    // 2. Stream Data (Requirement 3)
    const queryStream = new QueryStream(queryText, params);
    const stream = client.query(queryStream);

    // 3. CSV Formatting (Requirement 8 & 9)
    const transformer = stringify({ 
      header: true,
      delimiter: options.delimiter || ',',
      quote: options.quoteChar || '"',
      columns: options.columns ? options.columns.split(',') : null
    });

    const writer = fs.createWriteStream(filePath);
    stream.pipe(transformer).pipe(writer);

    let count = 0;
    stream.on('data', () => {
      count++;
      if (count % 100000 === 0 || count === job.progress.totalRows) {
        job.progress.processedRows = count;
        job.progress.percentage = Math.round((count / job.progress.totalRows) * 100);
      }
    });

    writer.on('finish', () => {
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      client.release();
    });

  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    client.release();
  }
}

// GET Status (Requirement 5)
app.get('/exports/:exportId/status', (req, res) => {
  const job = jobs[req.params.exportId];
  if (!job) return res.status(404).json({ error: "Not found" });
  res.json(job);
});

// GET Download (Requirement 6 & 10)
app.get('/exports/:exportId/download', (req, res) => {
  const job = jobs[req.params.exportId];
  if (!job || job.status !== 'completed') return res.status(404).send("Not ready");
  const filePath = path.join(EXPORTS_DIR, `export_${req.params.exportId}.csv`);

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="export_${req.params.exportId}.csv"`);
  res.setHeader('Accept-Ranges', 'bytes');

  if (req.headers['accept-encoding']?.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    return fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
  }
  res.sendFile(filePath);
});

// DELETE Cancel (Requirement 7)
app.delete('/exports/:exportId', (req, res) => {
  const id = req.params.exportId;
  if (jobs[id]) {
    delete jobs[id];
    const filePath = path.join(EXPORTS_DIR, `export_${id}.csv`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return res.status(204).send();
  }
  res.status(404).send();
});

// Health (Requirement 12)
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(3000, () => console.log('Service running on port 3000'));