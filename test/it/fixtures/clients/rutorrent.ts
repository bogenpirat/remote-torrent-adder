import { Client } from "../../../../src/models/clients";
import { basicAuth, type ClientProbe, trimTrailingSlash, wantedNames } from "../client-probe";
import { waitFor } from "../docker";

const BASE_URL = "http://127.0.0.1:18081";
const USERNAME = "rta";
const PASSWORD = "rta-it-pass";

const STATE = 3;
const LABEL = 14;
const DIRECTORY = 35;

const FILE_PATH = 0;
const FILE_PRIORITY = 4;

export const rutorrent: ClientProbe = {
    profile: "rutorrent",
    client: Client.RuTorrentWebUI,
    port: 18081,
    username: USERNAME,
    password: PASSWORD,
    label: "rta-it-label",
    dir: "/downloads/complete/rta-it",

    async prepare() {
        await waitFor("ruTorrent to load its settings", async () => {
            const response = await fetch(`${BASE_URL}/php/getplugins.php`, { headers: basicAuth(USERNAME, PASSWORD) });
            return response.ok ? true : null;
        });
    },

    async find(infoHash) {
        const response = await fetch(`${BASE_URL}/plugins/httprpc/action.php`, {
            method: "POST",
            headers: basicAuth(USERNAME, PASSWORD),
            body: new URLSearchParams({ mode: "list", cmd: "d.directory=" }),
        });
        const list = (await response.json()) as { t?: Record<string, string[]> };
        const torrent = list.t?.[infoHash.toUpperCase()];
        if (!torrent) {
            return null;
        }
        return {
            label: decodeURIComponent(torrent[LABEL] ?? "") || null,
            dir: trimTrailingSlash(torrent[DIRECTORY]),
            paused: torrent[STATE] === "0",
            raw: { fields: torrent },
        };
    },

    async wantedFiles(infoHash) {
        const response = await fetch(`${BASE_URL}/plugins/httprpc/action.php`, {
            method: "POST",
            headers: basicAuth(USERNAME, PASSWORD),
            body: new URLSearchParams({ mode: "fls", hash: infoHash.toUpperCase() }),
        });
        const files = (await response.json()) as string[][];
        return wantedNames(files, file => file[FILE_PATH] ?? "", file => Number(file[FILE_PRIORITY]) > 0);
    },
};
