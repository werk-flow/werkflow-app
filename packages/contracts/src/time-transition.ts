const payloadSchema = z.strictObject({
  action: z.enum(['start', 'switch', 'end']),
  expectedSessionId: uuidSchema.nullable(),
  expectedVersion: z.number().int().positive().nullable(),
  selection: timeActivitySelectionSchema.nullable(),
  acknowledgeLong: z.boolean(),
});
