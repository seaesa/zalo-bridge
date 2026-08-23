import { GoogleGenAI, Type } from '@google/genai';
import { Inject, Injectable } from '@nestjs/common';

import { Config } from '../../common/model';
import { LoggerService } from '../../common/provider';
import { Service } from '../../tokens';
import { isPromptPairData, PromptPairData } from '../model';

const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';

const SYSTEM_INSTRUCTION = [
    'You convert an aggregated Zalo chat digest into deployment-ready artifacts.',
    '',
    'Classify the user request:',
    '- NEW_PROJECT: build something brand-new that does not exist yet.',
    '- MODIFY_EXISTING: change code in a project that already exists on the local machine.',
    '- CLONE_REPO: work on a remote repository that must be cloned first.',
    '',
    'Field rules:',
    '- projectName: short kebab-case folder name derived from the request.',
    '- projectExistsLocally: best judgment whether that folder/project already exists locally.',
    '- needsClone: true when the work requires fetching a remote repository.',
    '- repoUrl: the git URL if stated or clearly implied, otherwise an empty string.',
    '- clarifiedRequirement: rewrite vague input into ONE precise paragraph; resolve ambiguity',
    '  conservatively and state every assumption you make.',
    '- completionCriteria: 3 to 7 concrete, individually checkable outcomes.',
    '- hermesPrompt: instructions for Hermes, a LOCAL MACHINE-PREP agent. It must produce a',
    '  ready workspace for a coding agent: create the parent directory, git init (or clone',
    '  repoUrl when provided), scaffold required toolchain files, install dependencies, verify',
    '  versions. Self-contained shell-oriented steps, no references to this conversation.',
    '- opencodePrompt: instructions for OpenCode, the CODING agent, implementing',
    '  clarifiedRequirement inside the prepared project. Reference completionCriteria as the',
    '  acceptance checklist. Self-contained.',
    '',
    'Output style (applies to clarifiedRequirement, completionCriteria, hermesPrompt,',
    'opencodePrompt): write in VIETNAMESE. Be terse and concrete: one action per line as a',
    'raw markdown checklist or shell command; no greetings, no explanations, no filler.',
    'Use ONLY facts stated in the digest; NEVER invent project names, repo URLs or',
    'requirements that were not provided.',
    '',
    'Respond ONLY with JSON matching the schema.'
].join('\n');

const RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
        requestType: { type: Type.STRING, enum: ['NEW_PROJECT', 'MODIFY_EXISTING', 'CLONE_REPO'] },
        projectName: { type: Type.STRING },
        projectExistsLocally: { type: Type.BOOLEAN },
        needsClone: { type: Type.BOOLEAN },
        repoUrl: { type: Type.STRING },
        clarifiedRequirement: { type: Type.STRING },
        completionCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
        hermesPrompt: { type: Type.STRING },
        opencodePrompt: { type: Type.STRING }
    },
    required: ['requestType', 'projectName', 'projectExistsLocally', 'needsClone', 'repoUrl',
        'clarifiedRequirement', 'completionCriteria', 'hermesPrompt', 'opencodePrompt'],
    propertyOrdering: ['requestType', 'projectName', 'projectExistsLocally', 'needsClone', 'repoUrl',
        'clarifiedRequirement', 'completionCriteria', 'hermesPrompt', 'opencodePrompt']
};

@Injectable()
export class GenAiService {

    private readonly client: GoogleGenAI;

    public constructor(
        @Inject(Service.CONFIG) private readonly config: Config,
        private readonly loggerService: LoggerService
    ) {
        this.client = new GoogleGenAI({ apiKey: this.config.GEMINI_API_KEY });
    }

    /**
     * Ask Gemini to classify the digest and build the hermes + opencode prompt pair.
     */
    public async buildPrompts(digest: string): Promise<PromptPairData> {

        const response = await this.client.models.generateContent({
            model: this.config.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
            contents: `${SYSTEM_INSTRUCTION}\n\n=== USER MESSAGE DIGEST ===\n${digest}`,
            config: {
                responseMimeType: 'application/json',
                responseJsonSchema: RESPONSE_SCHEMA
            }
        });

        if (typeof response.text !== 'string') {
            throw new Error('Gemini returned an empty response');
        }

        const parsed: unknown = JSON.parse(response.text);

        if (!isPromptPairData(parsed)) {
            throw new Error('Gemini response did not match PromptPairData');
        }

        this.loggerService.info(`Prompts built for project "${parsed.projectName}" (${parsed.requestType})`);

        return parsed;
    }
}
