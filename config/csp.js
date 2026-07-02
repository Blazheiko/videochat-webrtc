export const CSP_REPORT_URI = "/csp-report";
export const CSP_REPORT_ENDPOINT = "csp-endpoint";

const cspDirectives = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "connect-src": ["'self'", "ws:", "wss:"],
    "font-src": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "img-src": ["'self'", "data:"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "report-uri": [CSP_REPORT_URI],
    "report-to": [CSP_REPORT_ENDPOINT],
    "script-src": ["'self'"],
    "style-src": ["'self'"],
};

export default cspDirectives;
