import { z } from 'zod';
import { productCategorySchema, premixIngredientSchema } from '@/lib/schemas/product.schema';

const amount = z.number().finite().nonnegative().nullish();
const text = z.string().trim().nullish();
// Tenant, author, timestamps and relations are never taken from an update.
export const productFields = z.object({
  name: z.string().trim().min(1), category: productCategorySchema,
  subCategory: text, imageUrl: text, barcode: text, externalCode: text,
  costPerBottle: amount, sellingPricePerPortion: amount, portionVolumeMl: amount,
  bottleVolumeMl: z.number().finite().positive(), fullBottleWeightG: amount, emptyBottleWeightG: amount,
  reorderPointMl: amount, reorderQuantity: amount, defaultSupplierId: text,
  isActive: z.boolean().optional(), usesVolumeCalculator: z.boolean().optional(),
  costCalculationMode: z.enum(['auto','manual']).nullish(),
  premixIngredients: z.array(premixIngredientSchema).optional(),
});
export const patchFields = productFields.partial();
export type CatalogFields = z.infer<typeof productFields>;
