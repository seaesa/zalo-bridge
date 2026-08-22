import { Module } from '@nestjs/common';

import { CommonModule } from '../common';
import { Service } from '../tokens';
import { GenAiService } from './service';

@Module({
    imports: [
        CommonModule
    ],
    providers: [
        {
            provide: Service.GENAI,
            useClass: GenAiService
        }
    ],
    exports: [
        Service.GENAI
    ]
})
export class GenAiModule { }
