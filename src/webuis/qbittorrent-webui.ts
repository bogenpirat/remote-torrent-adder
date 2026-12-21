import { type Torrent, type TorrentFileSelection, type TorrentUploadConfig } from "../models/torrent";
import { type ClientSpecificSettingDescriptor, type ConnectionTestResult, HttpError, type TorrentAddingResult, TorrentWebUI } from "../models/webui";
import { toClientFileIndexes } from "../util/file-selection";
import { computeInfoHashesOfFile } from "../util/info-hash";
import { pollFor } from "../util/poll";

const TORRENT_ID_LENGTH = 40;

const CLIENT_SPECIFIC_SETTINGS: ReadonlyArray<ClientSpecificSettingDescriptor> = [
    {
        key: "forceStart",
        label: "Force start",
        type: "boolean",
        default: false,
        perTorrent: true,
        description: "Bypass the queueing system and start immediately. Needs WebAPI 2.11 or newer; older servers ignore it.",
    },
];

export class QBittorrentWebUI extends TorrentWebUI {
    public override async testConnection(): Promise<ConnectionTestResult> {
        try {
            const body = new URLSearchParams();
            body.append("username", this._settings.username);
            body.append("password", this._settings.password);
            const response = await fetch(this.createBaseUrl() + "/api/v2/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
                body
            });
            return this.toReachableResult(response.ok, response.status);
        } catch (error) {
            return this.toUnreachableResult(error);
        }
    }

    public override async sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult> {
        try {
            await this.authenticate();
            const fetchOpts = await this.createTorrentFetchOptions(torrent, config);
            const response = await this.fetch(this.createBaseUrl() + "/api/v2/torrents/add", fetchOpts);

            const responseBody = await response.text();
            const success = responseBody !== "Fails.";
            const { fileSelection } = config;
            if (success && fileSelection) {
                await this.selectFilesOfAddedTorrent("it was left stopped", () => this.skipFilesAndStart(torrent, fileSelection, config));
            }
            return {
                success,
                httpResponseCode: response.status,
                httpResponseBody: responseBody,
            };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    public override async setLabel(infoHash: string, label: string): Promise<TorrentAddingResult> {
        try {
            await this.authenticate();
            await this.createCategory(label);
            const body = new URLSearchParams();
            body.append("hashes", infoHash.toLowerCase());
            body.append("category", label);
            const response = await this.fetch(this.createBaseUrl() + "/api/v2/torrents/setCategory", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
                body
            });
            return { success: true, httpResponseCode: response.status, httpResponseBody: await response.text() };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    private async createCategory(category: string): Promise<void> {
        const body = new URLSearchParams();
        body.append("category", category);
        try {
            await this.fetch(this.createBaseUrl() + "/api/v2/torrents/createCategory", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
                body
            });
        } catch (error) {
            if (!(error instanceof HttpError && error.status === 409)) {
                throw error;
            }
        }
    }

    private async skipFilesAndStart(torrent: Torrent, fileSelection: TorrentFileSelection, config: TorrentUploadConfig): Promise<void> {
        const possibleIds = await this.computePossibleTorrentIds(torrent);
        const { hash, fileCount } = await pollFor("qBittorrent to list the torrent's files", () => this.findAddedTorrent(possibleIds));
        await this.postForm("/api/v2/torrents/filePrio", {
            hash,
            id: toClientFileIndexes(fileSelection, fileCount).join("|"),
            priority: "0"
        });
        if (this.getAddPaused(config)) {
            return;
        }
        if (this.getClientSpecific("forceStart", config)) {
            await this.postForm("/api/v2/torrents/setForceStart", { hashes: hash, value: "true" });
        } else {
            await this.postForm("/api/v2/torrents/start", { hashes: hash });
        }
    }

    private async computePossibleTorrentIds(torrent: Torrent): Promise<string[]> {
        const { v1, v2 } = await computeInfoHashesOfFile(torrent.data as Blob);
        return [v1, v2?.slice(0, TORRENT_ID_LENGTH)].filter(id => typeof id === "string");
    }

    private async findAddedTorrent(possibleIds: string[]): Promise<{ hash: string; fileCount: number } | null> {
        const torrentsUrl = this.createBaseUrl() + "/api/v2/torrents";
        const [added] = await (await this.fetch(`${torrentsUrl}/info?hashes=${possibleIds.join("|")}`)).json() as { hash: string }[];
        if (!added) {
            return null;
        }
        const files = await (await this.fetch(`${torrentsUrl}/files?hash=${added.hash}`)).json() as unknown[];
        return files.length > 0 ? { hash: added.hash, fileCount: files.length } : null;
    }

    private postForm(path: string, fields: Record<string, string>): Promise<Response> {
        return this.fetch(this.createBaseUrl() + path, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
            body: new URLSearchParams(fields)
        });
    }

    private async authenticate(): Promise<void> {
        const authenticationBody = new URLSearchParams();
        authenticationBody.append("username", this._settings.username);
        authenticationBody.append("password", this._settings.password);
        await this.fetch(this.createBaseUrl() + "/api/v2/auth/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded; charset=utf-8"
            },
            body: authenticationBody
        });
    }

    private async createTorrentFetchOptions(torrent: Torrent, config: TorrentUploadConfig): Promise<RequestInit> {
        const body = new FormData();
        if (torrent.isMagnet) {
            body.append("urls", torrent.data as string);
        } else {
            body.append("torrents", new File([torrent.data as Blob], torrent.name, { type: "application/x-bittorrent" }));
        }

        const dir = this.getDirectory(config);
        if (dir) {
            body.append("savepath", dir);
        }

        const label = this.getLabel(config);
        if (label) {
            body.append("category", label);
        }

        const isPartialAdd = config.fileSelection !== undefined;
        const addPaused = isPartialAdd || this.getAddPaused(config);
        if (addPaused !== null) {
            body.append("stopped", addPaused.toString());
        }

        if (!isPartialAdd && this.getClientSpecific("forceStart", config)) {
            body.append("forced", "true");
        }

        return { method: "POST", body };
    }

    override get clientSpecificSettingDescriptors(): ReadonlyArray<ClientSpecificSettingDescriptor> {
        return CLIENT_SPECIFIC_SETTINGS;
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
