import { Controller, Get, Header } from '@nestjs/common';
import { Public } from './common/http.js';

@Controller('legal-information')
export class PublicLegalController {
  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  findLegalInformation() {
    const value = (name: string) => process.env[name]?.trim() || null;
    return {
      operatorName: value('PUBLIC_LEGAL_OPERATOR_NAME'),
      taxId: value('PUBLIC_LEGAL_TAX_ID'),
      registrationNumber: value('PUBLIC_LEGAL_REGISTRATION_NUMBER'),
      address: value('PUBLIC_LEGAL_ADDRESS'),
      email: value('PUBLIC_LEGAL_EMAIL'),
      serviceName: value('PUBLIC_LEGAL_SERVICE_NAME'),
      paymentProvider: value('PUBLIC_LEGAL_PAYMENT_PROVIDER'),
      minimumTopUpRub: value('PUBLIC_LEGAL_MINIMUM_TOP_UP_RUB'),
      privacyPolicyUrl: value('PUBLIC_LEGAL_PRIVACY_POLICY_URL'),
      pricingUrl: value('PUBLIC_LEGAL_PRICING_URL'),
      aiProvider: value('PUBLIC_LEGAL_AI_PROVIDER'),
    };
  }
}
