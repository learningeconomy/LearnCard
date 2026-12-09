// Emit only fixed labels: package logs may contain resolved configuration.
const fs = require('node:fs');
const log = fs.readFileSync(process.argv[2], 'utf8');
const classes = [
    ['Serverless authentication or license', /SERVERLESS_ACCESS_KEY|license key|sign in|invalid access key|authentication.+serverless/i],
    ['AWS credentials or permissions', /CredentialsProviderError|ExpiredToken|InvalidClientTokenId|AccessDenied|not authorized|credentials.+(?:invalid|missing|expired)/i],
    ['Serverless configuration or variable resolution', /Cannot resolve|VARIABLE_RESOLUTION|configuration error|unrecognized configuration|configuration is invalid/i],
    ['Bundle, dependency, or package build', /Could not resolve|Build failed|bundle.+failed|Cannot find module|ERR_MODULE_NOT_FOUND|Cannot find package|esbuild.+error/i],
    ['Network or service connectivity', /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|network error/i],
];
const matches = classes.filter(([, pattern]) => pattern.test(log));
if (matches.length) {
    for (const [label] of matches) console.log(`Possible failure category: ${label}.`);
} else {
    console.log('Failure category could not be determined from the package log.');
}
