import { type Torrent, type TorrentFileSelection, type TorrentUploadConfig } from "../models/torrent";
import { type ConnectionTestResult, type TorrentAddingResult, TorrentWebUI } from "../models/webui";
import { toClientFileIndexes } from "../util/file-selection";
import { requireInfoHash } from "../util/info-hash";
import { pollFor } from "../util/poll";

export class QNAPDownloadStationWebUI extends TorrentWebUI {
    public override async testConnection(): Promise<ConnectionTestResult> {
        try {
            const payload = new FormData();
            payload.append("user", this.settings.username);
            payload.append("pass", btoa(this.settings.password));
            const response = await fetch(this.createQNAPDownloadStationBaseUrl() + "/Misc/Login", { method: "POST", body: payload });
            if (!response.ok) {
                return this.toReachableResult(false, response.status);
            }
            const json = await response.json();
            return this.toReachableResult(!!json["sid"], response.status);
        } catch (error) {
            return this.toUnreachableResult(error);
        }
    }

    public override async sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult> {
        try {
            const sessionId = await this.fetchSessionId();
            const fetchOptions = await this.createTorrentFetchOptions(sessionId, torrent, config);
            const response = await this.fetch(this.createAddingUrlForTorrent(torrent), fetchOptions);

            const responseText = await response.text();
            const errorCode = JSON.parse(responseText)["error"];
            const success = errorCode === 0 || errorCode === 8196;
            const { fileSelection } = config;
            if (success && fileSelection) {
                await this.selectFilesOfAddedTorrent("all of them are being downloaded", () =>
                    this.skipFiles(sessionId, torrent, fileSelection));
            }
            return {
                success,
                httpResponseCode: response.status,
                httpResponseBody: responseText,
            };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    private async skipFiles(sessionId: string, torrent: Torrent, fileSelection: TorrentFileSelection): Promise<void> {
        const hash = await requireInfoHash(torrent);
        const files = await pollFor("Download Station to list the torrent's files", async () => {
            const tasks = await this.callTaskApi<{ files?: { no: number }[] }[]>("GetFile", { sid: sessionId, hash });
            return tasks?.[0]?.files?.length ? tasks[0].files : null;
        });
        await Promise.all(toClientFileIndexes(fileSelection, files.length).map(position =>
            this.callTaskApi("SetFile", { sid: sessionId, hash, index: String(files[position]?.no ?? position), priority: "0" })));
    }

    private async callTaskApi<T>(method: string, fields: Record<string, string>): Promise<T | undefined> {
        const response = await this.fetch(`${this.createQNAPDownloadStationBaseUrl()}/Task/${method}`, {
            method: "POST",
            body: new URLSearchParams(fields)
        });
        const { error, reason, data } = await response.json();
        if (error !== 0) {
            throw new Error(`Task/${method} failed with error ${error} ${reason ?? ""}`.trim());
        }
        return data;
    }

    private createQNAPDownloadStationBaseUrl(): string {
        return [
            this.createBaseUrl(),
            "/downloadstation/V4",
        ].join("");
    }

    private createAddingUrlForTorrent(torrent: Torrent): string {
        return this.createQNAPDownloadStationBaseUrl() + (torrent.isMagnet ? "/Task/AddUrl" : "/Task/AddTorrent");
    }

    private async fetchSessionId(): Promise<string> {
        const loginUrl = this.createQNAPDownloadStationBaseUrl() + "/Misc/Login";
        const payload = new FormData();
        payload.append("user", this.settings.username);
        payload.append("pass", btoa(this.settings.password));
        const response = await this.fetch(loginUrl, { method: 'POST', body: payload });
        const responseJson = await response.json();
        if (!responseJson["sid"]) {
            throw new Error("Authentication failed");
        }
        return responseJson["sid"];
    }

    private async createTorrentFetchOptions(sessionId: string, torrent: Torrent, config: TorrentUploadConfig): Promise<RequestInit> {
        const payload = new FormData();
        payload.append("sid", sessionId);

        const dir = this.getDirectory(config);
        if (dir) {
            payload.append("temp", dir);
            payload.append("move", dir);
        }

        if (torrent.isMagnet) {
            payload.append("url", torrent.data as string);
        } else {
            payload.append("file", new Blob([await (torrent.data as Blob).arrayBuffer()], { type: "application/octet-stream" }), torrent.name);
        }

        return {
            method: 'POST',
            body: payload
        } as RequestInit;
    }

    override get isPartialAddSupported(): boolean {
        return true;
    }

    get isLabelSupported(): boolean {
        return false;
    }

    get isDirSupported(): boolean {
        return true;
    }

    get isAddPausedSupported(): boolean {
        return false;
    }
}
