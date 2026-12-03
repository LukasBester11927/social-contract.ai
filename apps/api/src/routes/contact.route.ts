import type { ContactEnquiryResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { contactEnquirySchema } from '../contact/contact.schemas';
import { createEnquiry, forwardEnquiry } from '../contact/contact.service';
import { requireCaptcha } from '../middleware/require-captcha';

/** Mounted at `/contact-enquiries`. */
export const contactRouter: Router = Router();

/**
 * Open to anyone, which is what a contact form is for. Two things stand in
 * the way of abuse: the captcha stops a script, and the per-IP limiter in the
 * service stops a person pasting the same message fifty times.
 *
 * Stored first, then forwarded to `CONTACT_ENQUIRY_EMAIL`. A failed or
 * unconfigured send is logged and the answer is still 201, as on the
 * feedback route: the enquiry is kept, `emailed_at` says whether it went, and
 * an error would only have the visitor send it again.
 */
contactRouter.post('/', requireCaptcha, async (req, res) => {
  const input = contactEnquirySchema.parse(req.body);

  const enquiry = await createEnquiry(input, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  try {
    const sent = await forwardEnquiry(enquiry);
    if (!sent) {
      req.log.warn(
        { enquiryId: enquiry.id },
        'CONTACT_ENQUIRY_EMAIL is not set, enquiry stored but not mailed',
      );
    }
  } catch (error) {
    req.log.error({ err: error, enquiryId: enquiry.id }, 'Enquiry mail failed');
  }

  const body: ContactEnquiryResponse = {
    id: enquiry.id,
    createdAt: enquiry.createdAt.toISOString(),
  };

  res.status(201).json(body);
});
