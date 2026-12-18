// Minimal local stand-in for Secrets Manager, KMS, SQS and S3 (HTTP/1.1). Prints its port.
const http = require('node:http');
const crypto = require('node:crypto');
const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
        const t = req.headers['x-amz-target'] || '';
        const json = o => {
            res.setHeader('content-type', 'application/x-amz-json-1.1');
            res.end(JSON.stringify(o));
        };
        if (t.startsWith('secretsmanager.'))
            return json({ Name: 'bundle', SecretString: 'secret-ok' });
        if (t.startsWith('TrentService.'))
            return json({ KeyId: 'k', CiphertextBlob: Buffer.from('kms-ok').toString('base64') });
        if (t.startsWith('AmazonSQS.')) {
            const m = JSON.parse(body).MessageBody;
            res.setHeader('content-type', 'application/x-amz-json-1.0');
            return res.end(
                JSON.stringify({
                    MessageId: 'sqs-ok',
                    MD5OfMessageBody: crypto.createHash('md5').update(m).digest('hex'),
                })
            );
        }
        if (req.url.startsWith('/model/')) {
            res.setHeader('content-type', 'application/json');
            return res.end('bedrock-ok');
        }
        if (req.url.startsWith('/b/k')) {
            if (req.method === 'PUT') {
                res.setHeader('ETag', '"s3-ok"');
                return res.end();
            }
            res.setHeader('content-type', 'text/plain');
            return res.end('s3-get-ok');
        }
        // Log unknown calls instead of echoing request data back in the response.
        console.error('unknown', req.method, req.url, t);
        res.statusCode = 400;
        res.setHeader('content-type', 'text/plain');
        res.end('unknown request');
    });
});
srv.listen(0, '127.0.0.1', () => {
    console.log(srv.address().port);
});
