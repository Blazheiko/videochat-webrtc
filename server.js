import uWS from "uWebSockets.js";
import { randomUUID } from "node:crypto";
import { CSP_REPORT_URI } from "./config/csp.js";
import { MIME_TYPES } from "./utils/mime-types.js";
import { cacheStaticSource } from "./utils/utils.js";
import {
    applyCspNonce,
    createCspNonce,
    setCsp,
} from "./utils/helperCsp.js";
const port = 9001;

const app = uWS.App();
let listen_socket = undefined;
const clients = new Map();
const rooms = new Map();
const MAX_MESSAGE_LENGTH = 1000;
const MAX_CSP_REPORT_LENGTH = 16 * 1024;
const SIGNAL_TYPES = new Set([
    "call:request",
    "call:accept",
    "call:decline",
    "call:end",
    "webrtc:offer",
    "webrtc:answer",
    "webrtc:ice-candidate",
]);

const getContentType = (url) => {
    if (url === "/") return MIME_TYPES.html;
    const ext = url.split(".").pop()?.toLowerCase();
    return MIME_TYPES[ext] ?? MIME_TYPES.default;
};

const isHtmlResponse = (contentType) => contentType.startsWith("text/html");

const toJson = (data) => JSON.stringify(data);

const getRoomParticipants = (room) => rooms.get(room)?.size ?? 0;

const addClientToRoom = (clientId, room) => {
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(clientId);
};

const removeClientFromRoom = (clientId, room) => {
    const roomClients = rooms.get(room);
    if (!roomClients) return 0;

    roomClients.delete(clientId);
    const participants = roomClients.size;

    if (participants === 0) {
        rooms.delete(room);
    }

    return participants;
};

const sendToClient = (clientId, data) => {
    const client = clients.get(clientId);
    if (!client) return;
    client.ws.send(toJson(data));
};

const sendToRoom = (room, data, excludeClientId) => {
    const roomClients = rooms.get(room);
    if (!roomClients) return;

    for (const clientId of roomClients) {
        if (clientId === excludeClientId) continue;
        sendToClient(clientId, data);
    }
};

const isValidRoom = (room) => /^[a-z0-9_-]{1,64}$/i.test(room);

const logCspReport = (body) => {
    const payload = body.toString("utf8");

    try {
        console.warn("CSP violation report:", JSON.parse(payload));
    } catch {
        console.warn("Invalid CSP violation report:", payload);
    }
};

const registerCspReportRoute = () => {
    app.post(CSP_REPORT_URI, (res) => {
        let body = Buffer.alloc(0);
        let completed = false;

        res.onAborted(() => {
            completed = true;
        });

        res.onData((chunk, isLast) => {
            if (completed) return;

            body = Buffer.concat([body, Buffer.from(chunk)]);

            if (body.length > MAX_CSP_REPORT_LENGTH) {
                completed = true;
                res.cork(() => {
                    res.writeStatus("413 Payload Too Large");
                    res.end();
                });
                res.close();
                return;
            }

            if (!isLast) return;

            completed = true;
            logCspReport(body);
            res.cork(() => {
                res.writeStatus("204 No Content");
                res.end();
            });
        });
    });
};

export const start = async () => {
    const cache = await cacheStaticSource();

    for (const [url, data] of cache) {
        const contentType = getContentType(url);
        app.get(url, (res) => {
            res.cork(() => {
                let responseData = data;

                if (isHtmlResponse(contentType)) {
                    const nonce = createCspNonce();
                    setCsp(res, nonce);
                    responseData = applyCspNonce(responseData, nonce);
                }

                res.writeHeader("Content-Type", contentType);
                res.end(responseData);
            });
        });
    }

    registerCspReportRoute();

    app.ws("/websocket/:room", {
        /* Options */
        compression: 0,
        maxPayloadLength: 16 * 1024,
        idleTimeout: 10,
        upgrade: (res, req, context) => {
            const room = req.getParameter(0) ?? "";

            if (!isValidRoom(room)) {
                res.cork(() => {
                    res.writeStatus("400 Bad Request");
                    res.end("Invalid room");
                });
                return;
            }

            const clientId = randomUUID();
            const topic = `room:${room}`;

            res.upgrade(
                { clientId, room, topic },
                req.getHeader("sec-websocket-key"),
                req.getHeader("sec-websocket-protocol"),
                req.getHeader("sec-websocket-extensions"),
                context,
            );
        },

        /* Handlers */
        open: (ws) => {
            const { clientId, room, topic } = ws.getUserData();

            clients.set(clientId, { id: clientId, room, ws });
            addClientToRoom(clientId, room);
            ws.subscribe(topic);

            const participants = getRoomParticipants(room);
            ws.send(
                toJson({
                    type: "ready",
                    clientId,
                    room,
                    participants,
                }),
            );
            sendToRoom(
                room,
                {
                    type: "peer:join",
                    clientId,
                    participants,
                },
                clientId,
            );
        },
        message: (ws, message) => {
            const { clientId, room } = ws.getUserData();
            let data;

            try {
                data = JSON.parse(Buffer.from(message).toString());
            } catch {
                return;
            }

            if (data?.type === "chat:message") {
                const text = String(data.text ?? "")
                    .trim()
                    .slice(0, MAX_MESSAGE_LENGTH);

                if (!text) return;

                sendToRoom(room, {
                    type: "chat:message",
                    clientId,
                    text,
                    createdAt: Date.now(),
                });
                return;
            }

            if (!SIGNAL_TYPES.has(data?.type)) return;

            if (
                data.type === "call:request" &&
                getRoomParticipants(room) !== 2
            ) {
                sendToClient(clientId, {
                    type: "call:error",
                    message:
                        "Video call is available only for two participants.",
                });
                return;
            }

            sendToRoom(
                room,
                {
                    ...data,
                    clientId,
                },
                clientId,
            );
        },
        drain: (ws) => {},
        close: (ws, code, message) => {
            const { clientId, room } = ws.getUserData();

            clients.delete(clientId);
            const participants = removeClientFromRoom(clientId, room);

            sendToRoom(room, {
                type: "peer:leave",
                clientId,
                participants,
            });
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
