export interface RelayDestination {

    onMessage(threadId: string, content: string): void;
}
