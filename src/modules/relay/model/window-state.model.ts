export interface WindowState {

    lines: string[];

    firstReceivedAt: number;

    quietTimer: NodeJS.Timeout | null;

    maxWaitTimer: NodeJS.Timeout | null;
}
