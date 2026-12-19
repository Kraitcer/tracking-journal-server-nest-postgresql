import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Body as Payload } from '../common/http.js';
import {
  normalizeUploadReferences,
  signUploadReferences,
} from '../uploads/upload-files.js';
import { DescriptionsService } from './descriptions.service.js';

type AuthenticatedRequest = Request & { user: { id: string } };

@Controller('descriptions')
export class DescriptionsController {
  constructor(private readonly descriptionsService: DescriptionsService) {}

  @Get()
  async findByEntity(
    @Query() query: Payload,
    @Req() req: AuthenticatedRequest,
  ) {
    const descriptions = await this.descriptionsService.findByEntity(query);
    return signUploadReferences(
      descriptions,
      req.user.id,
      `${req.protocol}://${req.get('host')}`,
    );
  }

  @Post()
  @HttpCode(200)
  async create(@Body() body: Payload, @Req() req: AuthenticatedRequest) {
    const normalized = await normalizeUploadReferences(body, req.user.id);
    const description = await this.descriptionsService.create(normalized);
    return signUploadReferences(
      description,
      req.user.id,
      `${req.protocol}://${req.get('host')}`,
    );
  }

  @Put('reorder')
  reorder() {
    // Reorder is currently not used for descriptions.
    return { message: 'No reordering required for descriptions' };
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() body: Payload,
    @Req() req: AuthenticatedRequest,
  ) {
    const normalized = await normalizeUploadReferences(body, req.user.id);
    const description = await this.descriptionsService.update(id, normalized);
    return signUploadReferences(
      description,
      req.user.id,
      `${req.protocol}://${req.get('host')}`,
    );
  }

  @Delete('by-entity')
  removeByEntity(@Query() query: Payload) {
    return this.descriptionsService.removeByEntity(query);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.descriptionsService.remove(id);
  }
}
