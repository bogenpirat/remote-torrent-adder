import { type Torrent, type TorrentFileSelection, type TorrentUploadConfig } from "../models/torrent";
import { type ConnectionTestResult, type TorrentAddingResult, TorrentWebUI } from "../models/webui";
import { blobToBase64 } from "../util/converter";
import { toClientFileIndexes } from "../util/file-selection";
import { requireInfoHash } from "../util/info-hash";
import { pollFor } from "../util/poll";

export class FloodWebUI extends TorrentWebUI {
    public override async testConnection(): Promise<ConnectionTestResult> {
        try {
            const response = await fetch(this.createBaseUrl() + "/api/auth/authenticate", {
                method: "POST",
                headers: { "Content-Type": "application/json; charset=UTF-8" },
                body: JSON.stringify({ username: this._settings.username, password: this._settings.password })
            });
            if (!response.ok) {
                return this.toReachableResult(false, response.status);
            }
            const json = await response.json();
            return this.toReachableResult(json.success === true, response.status);
        } catch (error) {
            return this.toUnreachableResult(error);
        }
    }

    public override async sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult> {
        try {
            const url = this.createBaseUrl() + (torrent.isMagnet ? "/api/torrents/add-urls" : "/api/torrents/add-files");

            const { fileSelection } = config;
            await this.authenticate();
            const fetchOpts = await this.createTorrentFetchOptions(torrent, fileSelection ? { ...config, addPaused: true } : config);
            const response = await this.fetch(url, fetchOpts);

            const success = response.status === 200 || response.status === 202;
            if (success && fileSelection) {
                await this.selectFilesOfAddedTorrent("it was left stopped", () =>
                    this.skipFilesAndStart(torrent, fileSelection, !this.getAddPaused(config)));
            }
            return {
                success,
                httpResponseCode: response.status,
                httpResponseBody: success ? null : await response.text(),
            };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    public override async setLabel(infoHash: string, label: string): Promise<TorrentAddingResult> {
        try {
            await this.authenticate();
            const response = await this.fetch(this.createBaseUrl() + "/api/torrents/tags", {
                method: "PATCH",
                headers: { "Content-Type": "application/json; charset=UTF-8" },
                body: JSON.stringify({ hashes: [infoHash.toUpperCase()], tags: [label] })
            });
            return { success: true, httpResponseCode: response.status, httpResponseBody: await response.text() };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    private async skipFilesAndStart(torrent: Torrent, fileSelection: TorrentFileSelection, start: boolean): Promise<void> {
        const hash = (await requireInfoHash(torrent)).toUpperCase();
        const contentsUrl = `${this.createBaseUrl()}/api/torrents/${hash}/contents`;
        const files = await pollFor("flood to list the torrent's files", async () => {
            const contents = await (await this.fetch(contentsUrl)).json() as unknown[];
            return contents.length > 0 ? contents : null;
        });
        await this.sendJson("PATCH", contentsUrl, { indices: toClientFileIndexes(fileSelection, files.length), priority: 0 });
        if (start) {
            await this.sendJson("POST", this.createBaseUrl() + "/api/torrents/start", { hashes: [hash] });
        }
    }

    private sendJson(method: string, url: string, body: Record<string, unknown>): Promise<Response> {
        return this.fetch(url, {
            method,
            headers: { "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify(body)
        });
    }

    private authenticate(): Promise<void> {
        return new Promise((resolve, reject) => {
            const authenticationUrl = this.createBaseUrl() + "/api/auth/authenticate";
            this.fetch(authenticationUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json; charset=UTF-8"
                },
                body: JSON.stringify({
                    username: this._settings.username,
                    password: this._settings.password
                })
            }).then(response =>
                response.json()
            ).then((json) => {
                if (json.success) {
                    resolve();
                } else {
                    reject(new Error("Authentication failed"));
                }
            }).catch(error => {
                reject(error);
            });
        });
    }

    private async createTorrentFetchOptions(torrent: Torrent, config: TorrentUploadConfig): Promise<RequestInit> {
        const body = torrent.isMagnet
            ? JSON.stringify(this.createPayloadForMagnet(torrent.data as string, config))
            : JSON.stringify(await this.createPayloadForTorrent(torrent, config));

        return {
            method: "POST",
            headers: {
                "Content-Type": "application/json; charset=UTF-8"
            },
            body
        };
    }

    private createPayloadForMagnet(magnetUri: string, config: TorrentUploadConfig): Record<string, unknown> {
        const tags = this.getLabel(config) ? [this.getLabel(config)] : [];
        return {
            urls: [magnetUri],
            start: !this.getAddPaused(config),
            destination: this.getDirectory(config) ?? "",
            tags,
            isBasePath: false,
            isCompleted: false
        };
    }

    private async createPayloadForTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<Record<string, unknown>> {
        const tags = this.getLabel(config) ? [this.getLabel(config)] : [];
        return {
            files: [await blobToBase64(torrent.data as Blob)],
            start: !this.getAddPaused(config),
            destination: this.getDirectory(config) ?? "",
            tags,
            isBasePath: false,
            isCompleted: false
        };
    }

    override get isPartialAddSupported(): boolean {
        return true;
    }

    get isLabelSupported(): boolean {
        return true;
    }

    get isDirSupported(): boolean {
        return true;
    }

    get isAddPausedSupported(): boolean {
        return true;
    }
}
