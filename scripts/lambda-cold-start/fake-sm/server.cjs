// Bench-only stand-in for Secrets Manager GetSecretValue: returns a tiny bundle after
// FAKE_SM_DELAY_MS (default 0; put latency on the toxiproxy "sm" proxy instead).
const http = require('node:http');
const delay = Number(process.env.FAKE_SM_DELAY_MS || 0);
http.createServer((req, res) => {
    req.resume();
    req.on('end', () =>
        setTimeout(() => {
            res.writeHead(200, { 'content-type': 'application/x-amz-json-1.1' });
            res.end(JSON.stringify({ ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:bench', Name: 'bench', VersionId: 'v1', SecretString: JSON.stringify({ BENCH_SECRET: '1' }), CreatedDate: 0 }));
        }, delay)
    );
}).listen(4566, '0.0.0.0');
