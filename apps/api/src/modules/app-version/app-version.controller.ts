import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { VersionPolicy } from '@mqr/shared';
import { Public } from '../../common/decorators/public.decorator.js';
import { AppVersionService } from './app-version.service.js';

/** Router for `/v1/app`: what the app reads when it opens. Open to any build, so an old one can show its update screen. */
@ApiTags('app')
@Controller('app')
export class AppVersionController {
  constructor(private readonly versions: AppVersionService) {}

  @Public()
  @Get('version-policy')
  @ApiOkResponse({ description: "Each platform's lowest working build and latest build (set in the API's code)" })
  policy(): VersionPolicy {
    return this.versions.policy();
  }
}
