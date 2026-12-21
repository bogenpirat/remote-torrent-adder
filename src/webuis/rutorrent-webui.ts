import { type Torrent, type TorrentFileSelection, type TorrentUploadConfig } from "../models/torrent";
import { type ClientSpecificSettingDescriptor, type ConnectionTestResult, type TorrentAddingResult, TorrentWebUI } from "../models/webui";
import { requireInfoHash } from "../util/info-hash";
import { pollFor } from "../util/poll";

const CLIENT_SPECIFIC_SETTINGS: ReadonlyArray<ClientSpecificSettingDescriptor> = [
    {
        key: "dontAddNamePath",
        label: "Don't add name path",
        type: "boolean",
        default: false,
        perTorrent: false,
        description: "Put content directly in the destination directory instead of letting rTorrent append the torrent's own folder name.",
    },
];

export class RuTorrentWebUI extends TorrentWebUI {
    public override testConnection(): Promise<ConnectionTestResult> {
        return this.probeWithBasicAuth(this.createBaseUrl() + "/");
    }

    public override async sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult> {
        try {
            const { fileSelection } = config;
            const url = this.createRutorrentBaseUrl(fileSelection ? { ...config, addPaused: true } : config);
            let payload: string | FormData;
            let headers: Record<string, string> = {};

            if (torrent.isMagnet) {
                payload = this.createPayloadForMagnet(torrent.data as string);
                headers = { "Content-Type": "application/x-www-form-urlencoded" };
            } else {
                payload = this.createPayloadForTorrent(torrent, config);
            }

            const response = await this.fetch(url, { method: 'POST', headers, body: payload });
            const responseBody = await response.text();
            const success = /result\[\]=Success/.test(response.url) || /addTorrentSuccess/.test(responseBody);
            if (success && fileSelection) {
                await this.selectFilesOfAddedTorrent("it was left stopped", () =>
                    this.skipFilesAndStart(torrent, fileSelection, !this.getAddPaused(config)));
            }
            return { success, httpResponseCode: response.status, httpResponseBody: responseBody };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    public override async setLabel(infoHash: string, label: string): Promise<TorrentAddingResult> {
        try {
            const response = await this.callHttpRpc(`mode=setlabel&hash=${infoHash.toUpperCase()}&v=${encodeURIComponent(encodeURIComponent(label))}`);
            return { success: true, httpResponseCode: response.status, httpResponseBody: await response.text() };
        } catch (error) {
            return this.toFailureResult(error);
        }
    }

    private async skipFilesAndStart(torrent: Torrent, { unwantedIndexes }: TorrentFileSelection, start: boolean): Promise<void> {
        const hash = (await requireInfoHash(torrent)).toUpperCase();
        await pollFor("ruTorrent to list the torrent's files", async () => {
            const files = await (await this.callHttpRpc(`mode=fls&hash=${hash}`)).json() as unknown[];
            return files.length > 0 ? files : null;
        });
        await this.callHttpRpc(`mode=setprio&hash=${hash}&s=0&${unwantedIndexes.map(index => `v=${index}`).join("&")}`);
        if (start) {
            await this.callHttpRpc(`mode=start&hash=${hash}`);
        }
    }

    private callHttpRpc(body: string): Promise<Response> {
        return this.fetch(this.createBaseUrl() + "/plugins/httprpc/action.php", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body
        });
    }

    createRutorrentBaseUrl(config: TorrentUploadConfig): string {
        const targetDir = this.getDirectory(config);
        const targetLabel = this.getLabel(config);
        const addPaused = this.getAddPaused(config);
        return [
            this.createBaseUrl(),
            "/php/addtorrent.php?",
            targetDir ? `dir_edit=${encodeURIComponent(targetDir)}&` : "",
            targetLabel ? `label=${encodeURIComponent(targetLabel)}&` : "",
            addPaused ? "torrents_start_stopped=1&" : "",
            this.getClientSpecific("dontAddNamePath", config) ? "not_add_path=1&" : "",
        ].join("");
    }

    override get clientSpecificSettingDescriptors(): ReadonlyArray<ClientSpecificSettingDescriptor> {
        return CLIENT_SPECIFIC_SETTINGS;
    }

    createPayloadForMagnet(magnetUri: string): string {
        return `url=${encodeURIComponent(magnetUri)}`;
    }

    createPayloadForTorrent(torrent: Torrent, config: TorrentUploadConfig): FormData {
        const message = new FormData();

        const dir = this.getDirectory(config);
        if (dir) {
            message.append("dir_edit", dir);
        }

        const label = this.getLabel(config);
        if (label) {
            message.append("label", label);
        }

        const blobData = new Blob([torrent.data], { type: "application/x-bittorrent" });
        const filename = torrent.name;
        message.append("torrent_file", blobData, filename);

        return message;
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
