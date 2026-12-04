import { z } from "zod";

export const completionNoteLimit = 8000;
export const completionNoteRequired = "Görevi tamamlamak için açıklama yazın.";
export const completionNoteSchema = z.string().trim().min(1, completionNoteRequired).max(completionNoteLimit);
