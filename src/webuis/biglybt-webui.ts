import { type Torrent, type TorrentFileSelection, type TorrentUploadConfig } from "../models/torrent";
import { type ConnectionTestResult, type TorrentAddingResult, TorrentWebUI } from "../models/webui";
import { blobToBase64 } from "../util/converter";
import { computeInfoHash } from "../util/info-hash";

export class BiglyBTWebUI extends TorrentWebUI {
    public override testConnection(): Promise<ConnectionTestResult> {
        return this.probeWithBasicAuth(this.createBaseUrl() + "/transmission/rpc");
    }

    public override async sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult> {
        try {
            const usesRpc = torrent.isMagnet || config.fileSelection !== undefined;
            const url = this.createBiglyBTBaseUrl(usesRpc, config);

            await this.fetchSessionCookie(url);

            const payload = await this.createPayload(torrent, config);

            const response = await this.fetch(url, { method: 'POST', body: payload });
            const responseBody = await response.text();
            const success = this.isSuccessResponse(responseBody);
            if (success && config.fileSelection && JSON.parse(responseBody)["arguments"]?.["torrent-duplicate"]) {
                throw new Error("The torrent is already in BiglyBT; its files were left as they are");
            }
            const label = this.getLabel(config);
            const infoHash = success && label ? await computeInfoHash(torrent) : null;
            if (label && infoHash) {
                return { ...await this.setLabel(infoHash, label), httpResponseBody: responseBody };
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
            const rpcUrl = this.createBaseUrl() + "/transmission/rpc";
            const sessionResponse = await this.fetchSessionCookie(rpcUrl);
            const response = await this.fetch(rpcUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json; charset=UTF-8",
                    "X-Transmission-Session-Id": sessionResponse.headers.get("X-Transmission-Session-Id") ?? ""
                },
                body: JSON.stringify({ method: "torrent-set", arguments: { ids: [infoHash.toUpperCase()], labels: [label] } })
            });
            const responseText = await response.text();
            return {
                success: this.isSuccessResponse(responseText),
                httpResponseCode: response.status,
                httpResponseBody: responseText,
            };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    private async createPayload(torrent: Torrent, config: TorrentUploadConfig): Promise<string | FormData> {
        if (torrent.isMagnet) {
            return this.createPayloadForMagnet(torrent.data as string, config);
        }
        if (config.fileSelection) {
            return this.createPayloadForPartialTorrent(torrent.data as Blob, config.fileSelection, config);
        }
        return this.createPayloadForTorrent(torrent);
    }

    private async createPayloadForPartialTorrent(data: Blob, fileSelection: TorrentFileSelection, config: TorrentUploadConfig): Promise<string> {
        return JSON.stringify({
            method: "torrent-add",
            arguments: {
                paused: this.getAddPaused(config),
                metainfo: await blobToBase64(data),
                "files-unwanted": fileSelection.unwantedIndexes
            }
        });
    }

    createBiglyBTBaseUrl(usesRpc: boolean, config: TorrentUploadConfig): string {
        return [
            this.createBaseUrl(),
            "/transmission/",
            usesRpc ? "rpc" : "upload",
            !usesRpc && this.getAddPaused(config) ? "?paused=true" : "",
        ].join("");
    }

    fetchSessionCookie(apiBaseUrl: string): Promise<Response> {
        return new Promise((resolve, reject) => {
            fetch(apiBaseUrl)
                .then(response => {
                    if (response.status !== 200 && response.status !== 409) {
                        reject(response);
                    } else {
                        resolve(response);
                    }
                }).catch(error => {
                    reject(error);
                });
        });
    }

    createPayloadForMagnet(magnetUri: string, config: TorrentUploadConfig): string {
        return JSON.stringify({ "method": "torrent-add", "arguments": { "paused": `${this.getAddPaused(config)}`, "filename": magnetUri } });
    }

    createPayloadForTorrent(torrent: Torrent): FormData {
        const payload = new FormData();

        const blobData = new Blob([torrent.data], { type: "application/x-bittorrent" });
        payload.append("torrent_files[]", blobData, torrent.name);

        return payload;
    }

    private isSuccessResponse(responseBody: string): boolean {
        if (/<h1>200: OK<\/h1>/.test(responseBody)) {
            return true;
        }
        try {
            return JSON.parse(responseBody)["result"] === "success";
        } catch {
            return false;
        }
    }


    override get isPartialAddSupported(): boolean {
        return true;
    }

    get isLabelSupported(): boolean {
        return true;
    }

    get isDirSupported(): boolean {
        return false;
    }

    get isAddPausedSupported(): boolean {
        return true;
    }
}
