import { Client } from "../../../../src/models/clients";
import { basicAuth, type ClientProbe, trimTrailingSlash, wantedNames } from "../client-probe";
import { waitFor } from "../docker";

const BASE_URL = "http://127.0.0.1:18030";
const SEEDER_URL = "http://127.0.0.1:18031";
const TRACKER_URL = "http://127.0.0.1:8000/announce";
const USERNAME = "rta";
const PASSWORD = "rta-it-pass";

async function get(path: string, baseUrl = BASE_URL): Promise<Response> {
    return fetch(`${baseUrl}${path}`, { headers: basicAuth(USERNAME, PASSWORD) });
}

async function seed(torrentFile: Blob, infoHash: string): Promise<void> {
    const response = await fetch(`${SEEDER_URL}/torrents`, {
        method: "POST",
        headers: basicAuth(USERNAME, PASSWORD),
        body: torrentFile,
    });
    if (!response.ok) {
        throw new Error(`The seeder answered ${response.status}: ${await response.text()}`);
    }
    await waitFor(`${infoHash} to be live on the seeder`, async () => {
        const stats = (await (await get(`/torrents/${infoHash}/stats/v1`, SEEDER_URL)).json()) as { state?: string };
        return stats.state === "live" ? true : null;
    }, { timeoutMs: 15_000 });
}

export const rqbit: ClientProbe = {
    profile: "rqbit",
    client: Client.RqbitWebUI,
    port: 18030,
    username: USERNAME,
    password: PASSWORD,
    label: "rta-it-label",
    dir: "/home/rqbit/downloads/rta-it",

    async prepare() {
        await waitFor("rqbit to answer", async () => ((await get("/torrents")).ok ? true : null));
        await waitFor("the rqbit seeder to answer", async () => ((await get("/torrents", SEEDER_URL)).ok ? true : null));
    },

    async createMagnet(torrents) {
        const { url, name, infoHash } = torrents.createTorrent();
        await seed(await (await fetch(url)).blob(), infoHash);
        return {
            url: `magnet:?xt=urn:btih:${infoHash}&dn=${name}&tr=${encodeURIComponent(TRACKER_URL)}`,
            name,
            infoHash,
        };
    },

    async find(infoHash) {
        const details = await get(`/torrents/${infoHash}`);
        if (!details.ok) {
            return null;
        }
        const torrent = (await details.json()) as Record<string, unknown>;
        const stats = (await (await get(`/torrents/${infoHash}/stats/v1`)).json()) as { state?: string };
        if (stats.state === "initializing") {
            return null;
        }
        return {
            label: null,
            dir: trimTrailingSlash(torrent.output_folder as string),
            paused: stats.state === "paused",
            raw: { ...torrent, state: stats.state },
        };
    },

    async wantedFiles(infoHash) {
        const { files } = (await (await get(`/torrents/${infoHash}`)).json()) as { files: { name: string; included: boolean }[] };
        return wantedNames(files, file => file.name, file => file.included);
    },
};
