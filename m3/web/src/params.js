import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
  campaign: value => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? value : undefined,
  invite: value => /^[a-zA-Z0-9_-]+$/.test(value) ? value : undefined,
  slug: value => !/[/%\\\0]/.test(value) && !['.', '..'].includes(value) ? value : undefined,
});
