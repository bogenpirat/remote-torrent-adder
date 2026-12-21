import { type Client } from './clients';
import { type Torrent, type TorrentUploadConfig } from './torrent';

export interface WebUISettings {
    id: string;

    client: Client;
    name: string;

    host: string;
    port: number | null;
    secure: boolean;
    relativePath: string | null;

    username: string;
    password: string;

    showPerTorrentConfigSelector: boolean;
    useAlternativeLabelDirChooser?: boolean;
    defaultLabel: string | null;
    defaultDir: string | null;
    labels: Array<string>;
    dirs: Array<string>;
    addPaused: boolean;
    autoLabelDirSettings: Array<AutoLabelDirSetting>;

    clientSpecificSettings: Record<string, unknown>;
}

export interface ClientSpecificSettingDescriptor {
    key: string;
    label: string;
    type: "boolean";
    default: boolean;
    perTorrent: boolean;
    description?: string;
}

export class HttpError extends Error {
    constructor(public readonly status: number, public readonly body: string) {
        super(`HTTP error ${status}`);
        this.name = "HttpError";
    }
}

export abstract class TorrentWebUI {
    _settings: WebUISettings;

    constructor(settings: WebUISettings) {
        this._settings = settings;
    }

    get name(): string {
        return this._settings.name;
    }

    get client(): Client {
        return this._settings.client;
    }

    get settings(): WebUISettings {
        return this._settings;
    }

    abstract get isLabelSupported(): boolean;
    abstract get isDirSupported(): boolean;
    abstract get isAddPausedSupported(): boolean;

    get isLabelDirChooserSupported(): boolean {
        return this.isLabelSupported || this.isDirSupported || this.isAddPausedSupported;
    }

    get isPartialAddSupported(): boolean {
        return false;
    }

    get isConnectionTestSupported(): boolean {
        return true;
    }

    get clientSpecificSettingDescriptors(): ReadonlyArray<ClientSpecificSettingDescriptor> {
        return [];
    }

    public abstract sendTorrent(torrent: Torrent, config: TorrentUploadConfig): Promise<TorrentAddingResult>;

    public setLabel(_infoHash: string, _label: string): Promise<TorrentAddingResult> {
        return Promise.resolve({ success: false, httpResponseCode: 0, httpResponseBody: `${this.client} does not support labels` });
    }

    public async testConnection(): Promise<ConnectionTestResult> {
        try {
            const response = await fetch(this.createBaseUrl(), { method: "GET" });
            return {
                reachable: true,
                authenticated: null,
                httpResponseCode: response.status,
                message: "Reachable (credentials not checked for this client)",
            };
        } catch (error) {
            return this.toUnreachableResult(error);
        }
    }

    protected toReachableResult(authenticated: boolean, httpResponseCode: number): ConnectionTestResult {
        return {
            reachable: true,
            authenticated,
            httpResponseCode,
            message: authenticated
                ? "Reachable & authenticated"
                : "Reachable, but authentication failed",
        };
    }

    protected toUnreachableResult(error: unknown): ConnectionTestResult {
        return {
            reachable: false,
            authenticated: null,
            httpResponseCode: error instanceof HttpError ? error.status : 0,
            message: `Could not reach server: ${(error as Error)?.message ?? error}`,
        };
    }

    protected createBasicAuthHeaders(): Record<string, string> {
        if (this._settings.username || this._settings.password) {
            return { "Authorization": "Basic " + btoa(`${this._settings.username}:${this._settings.password}`) };
        }
        return {};
    }

    protected async probeWithBasicAuth(url: string): Promise<ConnectionTestResult> {
        try {
            const response = await fetch(url, { method: "GET", headers: this.createBasicAuthHeaders() });
            const authenticated = response.status !== 401 && response.status !== 403;
            return this.toReachableResult(authenticated, response.status);
        } catch (error) {
            return this.toUnreachableResult(error);
        }
    }

    createBaseUrl(): string {
        let portPart: string;
        if(this._settings.port === null || this._settings.port === undefined) {
            portPart = "";
        } else if(this.settings.secure && this._settings.port === 443) {
            portPart = "";
        } else if(!this.settings.secure && this._settings.port === 80) {
            portPart = "";
        } else {
            portPart = `:${this._settings.port}`;
        }
        return [
            "http",
            this.settings.secure ? "s" : "",
            "://",
            this.settings.host,
            portPart,
            this.settings.relativePath ? this.addLeadingAndTrimTrailingSlashes(this.settings.relativePath) : "",
        ].join("");
    }

    createBaseUrlPatternForFilter(): string {
        return this.createBaseUrl().replace(/\/+$/, "") + "/";
    }

    protected async fetch(url: string, options?: RequestInit): Promise<Response> {
        const res: Response = await fetch(url, options);
        if (!res.ok) {
            throw new HttpError(res.status, await res.text().catch(() => ""));
        }
        return res;
    }

    protected async selectFilesOfAddedTorrent(stateOnFailure: string, selectFiles: () => Promise<void>): Promise<void> {
        try {
            await selectFiles();
        } catch (error) {
            const reason = error instanceof HttpError ? `${error.message} ${error.body}`.trim() : (error as Error)?.message ?? error;
            throw new Error(`The torrent was added, but its files could not be selected, so ${stateOnFailure}: ${reason}`, { cause: error });
        }
    }

    protected toFailureResult(error: unknown): TorrentAddingResult {
        if (error instanceof HttpError) {
            return { success: false, httpResponseCode: error.status, httpResponseBody: error.body };
        }
        return { success: false, httpResponseCode: 0, httpResponseBody: (error as Error)?.message ?? null };
    }

    protected addLeadingAndTrimTrailingSlashes(urlPart: string): string {
        if (!urlPart) {
            return "";
        }
        return "/" + urlPart.replace(/^\/+|\/+$/g, "");
    }

    protected getDirectory(config: TorrentUploadConfig): string | null {
        return config.dir ?? this.settings.defaultDir ?? null;
    }

    protected getLabel(config: TorrentUploadConfig): string | null {
        return config.label ?? this.settings.defaultLabel ?? null;
    }

    protected getAddPaused(config: TorrentUploadConfig): boolean | null {
        return config.addPaused ?? this.settings.addPaused ?? false;
    }

    protected getClientSpecific(key: string, config: TorrentUploadConfig): boolean {
        const descriptor = this.clientSpecificSettingDescriptors.find(candidate => candidate.key === key);
        return config.clientSpecificSettings?.[key]
            ?? (this.settings.clientSpecificSettings?.[key] as boolean | undefined)
            ?? descriptor?.default
            ?? false;
    }

}

export interface TorrentAddingResult {
    success: boolean;
    httpResponseCode: number;
    httpResponseBody: string | null;
}

export interface ConnectionTestResult {
    reachable: boolean;
    authenticated: boolean | null;
    httpResponseCode: number;
    message: string;
}

export interface AutoLabelDirSetting {
    criteria: Array<AutoLabelDirCriterion>;
    label: string | null;
    dir: string | null;
}

export interface AutoLabelDirCriterion {
    field: "trackerUrl" | "filePath" | "torrentName";
    value: string;
}