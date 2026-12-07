import type { FeatureCollection } from 'geojson'
import type { HucFields } from '../../map/huc'

export type Project = HucFields & {
  id: string
  name: string
  location: string | null
  description: string | null
  latitude: number | null
  longitude: number | null
  /** Shapes from the Map tab, as GeoJSON. */
  map_shapes: FeatureCollection | null
  /** Google Drive folder for the project's files. */
  drive_folder_id: string | null
  /** Cover image: object path in the project-covers Storage bucket. */
  cover_path: string | null
  /** One of STAGES (stages.ts); new projects start in 'planning'. */
  stage: string
  /** The program the project belongs to (public.programs); its people are copied onto the project. */
  program_id: string | null
  /** Shown on the public map (/public). */
  is_public: boolean
  created_at: string
  updated_at: string
}

export const PROJECT_COLUMNS = 'id, name, location, description, latitude, longitude, map_shapes, drive_folder_id, cover_path, stage, is_public, program_id, huc10, huc10_name, huc8, huc8_name, created_at, updated_at'
