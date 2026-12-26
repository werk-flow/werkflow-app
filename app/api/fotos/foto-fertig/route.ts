import { PHOTO_TOPICS } from '@/lib/photo-cases/customer-form';
import { PHOTO_MOTIFS } from '@/lib/photo-cases/customer-motifs';
import {
  answerCustomer,
  handleLinkRequest,
  refuseCall,
  refuseCustomer,
} from '@/lib/photo-cases/customer-route';
import { discardPhotoUpload, keepCleanPhoto, photoSchema } from '@/lib/photo-cases/photo-upload';
import { z } from '@/lib/zod';

const uploadedSchema = photoSchema.extend({ topic: z.enum(PHOTO_TOPICS), slot: z.string().max(20) });

/**
 * Stores what is left of an uploaded photo without metadata and registers it. A refused registration leaves a copy
 * the ticket already queued for the purge. After a lost answer the page asks for a new ticket, which says that the
 * photo is stored; a second call here finds no upload.
 */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, uploadedSchema, async (admin, link, { id, topic, slot }) => {
    const motif = PHOTO_MOTIFS[topic].find((candidate) => candidate.slot === slot);
    if (!motif) return refuseCustomer('invalid_input');
    const kept = await keepCleanPhoto(link, id);
    if (typeof kept === 'string') return refuseCustomer(kept);
    const { error } = await admin.rpc('store_photo_case_file', {
      p_organization_id: link.organizationId,
      p_link_hash: link.hash,
      p_file_id: id,
      p_topic: topic,
      p_slot: slot,
      p_title: motif.title,
      p_storage_path: kept.path,
      p_size_bytes: kept.sizeBytes,
    });
    if (error) return refuseCall(error, 'photoStoreRoute: store_photo_case_file failed');
    await discardPhotoUpload(link, id);
    return answerCustomer({ stored: true });
  });
}
