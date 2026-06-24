import uWS from "uWebSockets.js";
import { MIME_TYPES } from "./utils/mime-types.js";
import { cacheStaticSource } from "./utils/utils.js";
const port = 9001;

const app = uWS.App();
let listen_socket = undefined;

const getContentType = (url) => {
    if (url === "/") return MIME_TYPES.html;
    const ext = url.split(".").pop()?.toLowerCase();
    return MIME_TYPES[ext] ?? MIME_TYPES.default;
};

export const start = async () => {
    const cache = await cacheStaticSource();

    for (const [url, data] of cache) {
        const contentType = getContentType(url);
        app.get(url, (res) => {
            res.cork(() => {
                res.writeHeader("Content-Type", contentType);
                res.end(data);
            });
        });
    }

    // app.get("/", (res) => {
    //     const url = "index.html";
    //     const data = cache.get(url);
    //     const contentType = getContentType(url);
    //     res.cork(() => {
    //         res.writeHeader("Content-Type", contentType);
    //         res.end(data);
    //     });
    // })
    app.ws("/websocket/:token", {
        /* Options */
        compression: 0,
        maxPayloadLength: 16 * 1024 * 1024,
        idleTimeout: 10,

        /* Handlers */
        open: (ws) => {
            /* Let this client listen to topic "broadcast" */
            ws.subscribe("broadcast");
        },
        message: (ws, message, isBinary) => {
            /* Broadcast this message */
            ws.publish("broadcast", message, isBinary);
        },
        drain: (ws) => {},
        close: (ws, code, message) => {
            /* The library guarantees proper unsubscription at close */
        },
    })
        .any("/*", (res, req) => {
            res.cork(() => {
                res.writeStatus("404");
                res.end("Nothing to see here!");
            });
        })
        .listen(port, (token) => {
            if (token) {
                console.log("Listening to port " + port);
                listen_socket = token;
            } else {
                console.log("Failed to listen to port " + port);
            }
        });
};

export const stop = () => {
    if (listen_socket !== undefined) {
        uWS.us_listen_socket_close(listen_socket);
        listen_socket = undefined;
    }
};

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
