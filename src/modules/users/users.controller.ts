import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  Body,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CurrentUser, AuthenticatedUser } from '../../common/security/decorators';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) { }

  @Get('me/profile')
  async getMyProfile(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: { lang?: string },
  ) {
    const profile = await this.usersService.getProfile(principal.id, query.lang || 'te');
    return {
      success: true,
      data: profile,
    };
  }

  @Patch('me/profile')
  async updateMyProfile(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    const updated = await this.usersService.updateProfile(principal.id, body);
    return {
      success: true,
      message: 'Devotee profile updated successfully.',
      data: updated,
    };
  }

  @Post('me/profile/photo')
  async uploadPhoto(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { imageBase64: string; email?: string; phoneNumber?: string; fullName?: string },
  ) {
    if (!body.imageBase64) {
      throw new BadRequestException('imageBase64 is required.');
    }
    return this.usersService.uploadProfilePhoto(principal.id, body.imageBase64, {
      email: body.email,
      phoneNumber: body.phoneNumber,
      fullName: body.fullName,
    });
  }

  @Post('me/send-deletion-otp')
  async sendDeletionOtp(@CurrentUser() principal: AuthenticatedUser) {
    return this.usersService.sendDeletionEmailOtp(principal.id);
  }

  @Post('me/create-password')
  async createPassword(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { password: string; confirmPassword: string },
  ) {
    return this.usersService.createUserPassword(principal.id, body.password, body.confirmPassword);
  }

  @Post('me/change-password')
  async changePassword(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { currentPassword?: string; newPassword: string; confirmPassword: string },
  ) {
    return this.usersService.changeUserPassword(
      principal.id,
      body.currentPassword,
      body.newPassword,
      body.confirmPassword,
      (principal as any).sessionId,
    );
  }

  @Post('me/password/request-otp')
  async requestPasswordUpdateOtp(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { channel: 'EMAIL' | 'MOBILE'; identifier?: string },
  ) {
    return this.usersService.requestPasswordUpdateOtp(principal.id, body.channel, body.identifier);
  }

  @Post('me/password/verify-otp')
  async verifyPasswordUpdateOtp(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { channel: 'EMAIL' | 'MOBILE'; identifier?: string; otp: string },
  ) {
    return this.usersService.verifyPasswordUpdateOtp(
      principal.id,
      body.channel,
      body.identifier,
      body.otp,
    );
  }

  @Post('me/password/save')
  async saveVerifiedPassword(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { password: string; confirmPassword: string },
  ) {
    return this.usersService.saveVerifiedPassword(principal.id, body.password, body.confirmPassword);
  }

  @Post('me/mobile/request-otp')
  async requestMobileLinkOtp(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { phoneNumber: string },
  ) {
    return this.usersService.requestMobileLinkOtp(principal.id, body.phoneNumber);
  }

  @Post('me/mobile/verify')
  async verifyMobileLink(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { phoneNumber: string; otp: string; firebaseIdToken?: string },
  ) {
    return this.usersService.verifyAndLinkMobile(
      principal.id,
      body.phoneNumber,
      body.otp,
      body.firebaseIdToken,
    );
  }

  @Post('me/email/request-otp')
  async requestEmailLinkOtp(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { email: string },
  ) {
    return this.usersService.requestEmailLinkOtp(principal.id, body.email);
  }

  @Post('me/email/verify')
  async verifyEmailLink(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { email: string; otp: string },
  ) {
    return this.usersService.verifyAndLinkEmail(principal.id, body.email, body.otp);
  }

  @Get('me/linked-accounts')
  async getLinkedAccounts(@CurrentUser() principal: AuthenticatedUser) {
    return this.usersService.getLinkedAccounts(principal.id);
  }

  @Post('me/unlink-provider')
  async unlinkProvider(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { provider: 'google' | 'apple' },
  ) {
    if (body?.provider !== 'google' && body?.provider !== 'apple') {
      throw new BadRequestException('Provider must be google or apple.');
    }
    return this.usersService.unlinkProvider(principal.id, body.provider, (principal as any).sessionId);
  }

  @Get('me/sessions')
  async getActiveSessions(@CurrentUser() principal: AuthenticatedUser) {
    return this.usersService.getActiveSessions(principal.id, (principal as any).sessionId);
  }

  @Delete('me/sessions/:sessionId')
  async revokeSession(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('sessionId') sessionId: string,
  ) {
    return this.usersService.revokeUserSession(principal.id, sessionId);
  }

  @Post('me/sessions/logout-all')
  async logoutAllSessions(@CurrentUser() principal: AuthenticatedUser) {
    return this.usersService.logoutAllUserSessions(principal.id);
  }

  @Post('me/request-deletion')
  async requestAccountDeletion(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { otp: string; reason?: string },
  ) {
    if (!body.otp || body.otp.trim().length !== 6) {
      throw new BadRequestException('Please enter the 6-digit OTP sent to your registered email.');
    }
    return this.usersService.requestAccountDeletion(principal.id, body.otp.trim(), body.reason);
  }

  @Get('me/bookmarks')
  async getMyBookmarks(@CurrentUser() principal: AuthenticatedUser) {
    const bookmarks = await this.usersService.getBookmarks(principal.id);
    return {
      success: true,
      data: bookmarks,
    };
  }

  @Post('me/bookmarks/toggle')
  async toggleBookmark(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { itemId: string; itemType: string; title: string; subtitle?: string; thumbnailUrl?: string },
  ) {
    return this.usersService.toggleBookmark(principal.id, body);
  }

  @Get('me/bookmarks/check')
  async checkBookmark(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: { itemId: string },
  ) {
    if (!query.itemId) {
      return { success: true, isBookmarked: false };
    }
    return this.usersService.checkBookmark(principal.id, query.itemId);
  }

  @Post('me/bookmarks')
  async addBookmark(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { itemId: string; itemType: string; title: string; subtitle?: string; thumbnailUrl?: string },
  ) {
    return this.usersService.addBookmark(principal.id, body);
  }

  @Get('me/bookmarks/delete')
  async deleteBookmarkViaGet(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: { id: string },
  ) {
    if (!query.id) throw new BadRequestException('Bookmark id is required');
    return this.usersService.removeBookmark(principal.id, query.id);
  }

  @Get('me/preferences')
  async getPreferences(@CurrentUser() principal: AuthenticatedUser) {
    const data = await this.usersService.getPreferences(principal.id);
    return {
      success: true,
      data,
    };
  }

  @Patch('me/preferences')
  async updatePreferences(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { preferredLang?: string; devotionalUpdatesEnabled?: boolean },
  ) {
    return this.usersService.updatePreferences(principal.id, body);
  }

  @Get('me/favorite-temples')
  async getFavoriteTemples(@CurrentUser() principal: AuthenticatedUser) {
    return this.usersService.getFavoriteTemples(principal.id);
  }

  @Post('me/favorite-temples/:templeId')
  async addFavoriteTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('templeId') templeId: string,
  ) {
    return this.usersService.addFavoriteTemple(principal.id, parseInt(templeId, 10));
  }

  @Delete('me/favorite-temples/:templeId')
  async removeFavoriteTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('templeId') templeId: string,
  ) {
    return this.usersService.removeFavoriteTemple(principal.id, parseInt(templeId, 10));
  }
}
