// The one place that picks the backend: Supabase (createMockRepository from mockRepository.ts is the offline demo).
import type { Repository } from '@/lib/data/repository'
import { createSupabaseRepository } from '@/lib/data/supabaseRepository'

export type { FileRef, LookupItem, Project, Repository, Row } from '@/lib/data/repository'

export const repository: Repository = createSupabaseRepository()
