import { RequestType } from './request-type.enum';

export interface PromptPairData {

    readonly requestType: RequestType;

    readonly projectName: string;

    readonly projectExistsLocally: boolean;

    readonly needsClone: boolean;

    readonly repoUrl: string;

    readonly clarifiedRequirement: string;

    readonly completionCriteria: string[];

    readonly hermesPrompt: string;

    readonly opencodePrompt: string;
}

export const isPromptPairData = (value: unknown): value is PromptPairData => {

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }

    const record: Partial<Record<keyof PromptPairData, unknown>> = value;

    return typeof record.requestType === 'string'
        && Object.values(RequestType).some(requestType => requestType === record.requestType)
        && typeof record.projectName === 'string'
        && typeof record.projectExistsLocally === 'boolean'
        && typeof record.needsClone === 'boolean'
        && typeof record.repoUrl === 'string'
        && typeof record.clarifiedRequirement === 'string'
        && Array.isArray(record.completionCriteria)
        && record.completionCriteria.every(item => typeof item === 'string')
        && typeof record.hermesPrompt === 'string'
        && typeof record.opencodePrompt === 'string';
};
