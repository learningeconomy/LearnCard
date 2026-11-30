// Minimal HTTP/2 stand-in for Bedrock Runtime InvokeModel. Prints its port.
const http2 = require('node:http2');
const s = http2.createServer((req, res) => {
    let b = '';
    req.on('data', c => (b += c));
    req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        res.end(req.url.startsWith('/model/') ? 'bedrock-ok' : 'bad ' + req.url);
    });
});
s.listen(0, '127.0.0.1', () => console.log(s.address().port));
