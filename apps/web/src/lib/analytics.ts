type EventProps = Record<string, string | number | boolean>;

declare global {
    interface Window {
        umami?: {
            track: (event: string, data?: EventProps) => void;
        };
    }
}

export function track(event: string, props?: EventProps): void {
    if (typeof window === "undefined") return;
    try {
        window.umami?.track(event, props);
    } catch {
        // Ignore analytics failures so user actions never break
    }
}
