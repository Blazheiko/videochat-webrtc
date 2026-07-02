import { randomBytes } from "node:crypto";
import cspDirectives, {
    CSP_REPORT_ENDPOINT,
    CSP_REPORT_URI,
} from "../config/csp.js";

const CSP_NONCE_PLACEHOLDER = "__NONCE__";
const NONCE_DIRECTIVE = "script-src";
const REPORTING_ENDPOINTS_VALUE = `${CSP_REPORT_ENDPOINT}="${CSP_REPORT_URI}"`;

export const createCspNonce = () => randomBytes(16).toString("base64");

export const applyCspNonce = (data, nonce) =>
    data.replaceAll(CSP_NONCE_PLACEHOLDER, nonce);

const getDirectiveSources = (directive, sources, nonce) => {
    if (directive !== NONCE_DIRECTIVE || !nonce) return sources;
    return [...sources, `'nonce-${nonce}'`];
};

const buildCspHeaderValue = (nonce) =>
    Object.entries(cspDirectives)
        .map(([directive, sources]) => {
            const directiveSources = getDirectiveSources(
                directive,
                sources,
                nonce,
            );
            return `${directive} ${directiveSources.join(" ")}`;
        })
        .join("; ");

export const setCsp = (res, nonce) => {
    res.writeHeader("Reporting-Endpoints", REPORTING_ENDPOINTS_VALUE);
    res.writeHeader("Content-Security-Policy", buildCspHeaderValue(nonce));
    return res;
};
