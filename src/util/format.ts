const BYTE_UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"] as const;
const BYTES_PER_UNIT_STEP = 1024;

export function formatBytes(bytes: number): string {
    let value = bytes;
    let unitIndex = 0;
    while (Math.round(value) >= BYTES_PER_UNIT_STEP && unitIndex < BYTE_UNITS.length - 1) {
        value /= BYTES_PER_UNIT_STEP;
        unitIndex += 1;
    }
    return `${value.toLocaleString(undefined, { maximumFractionDigits: fractionDigits(value) })} ${BYTE_UNITS[unitIndex]}`;
}

export function formatCount(count: number, noun: string): string {
    return `${count.toLocaleString()} ${count === 1 ? noun : `${noun}s`}`;
}

export function formatDateTime(date: Date): string {
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function fractionDigits(value: number): number {
    if (value >= 100) {
        return 0;
    }
    return value >= 10 ? 1 : 2;
}
