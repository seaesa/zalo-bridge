import { Module } from '@nestjs/common';

import { CommonModule } from '../common';
import { ZaloService } from './service';

@Module({
    imports: [
        CommonModule
    ],
    providers: [
        ZaloService
    ],
    exports: []
})
export class ZaloModule { }
