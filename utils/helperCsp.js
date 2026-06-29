import cspDirectives from "../config/csp.js";

const cspHeaderValue = Object.entries(cspDirectives)
    .map(([directive, sources]) => `${directive} ${sources.join(" ")}`)
    .join("; ");

export const setCsp = (res) => {
    res.writeHeader("Content-Security-Policy", cspHeaderValue);
    return res;
};
