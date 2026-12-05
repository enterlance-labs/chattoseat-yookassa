import { Injectable, NotFoundException } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseProfile, Profile } from './profile';

export function loadProfiles(directory: string): Map<string, Profile> {
  const profiles = new Map<string, Profile>();
  const files = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  for (const file of files) {
    const profile = parseProfile(JSON.parse(readFileSync(join(directory, file), 'utf8')), file);
    if (profiles.has(profile.id)) throw new Error(`${file}: профиль ${profile.id} уже задан`);
    profiles.set(profile.id, profile);
  }
  if (profiles.size === 0) throw new Error(`В ${directory} нет ни одного профиля`);
  return profiles;
}

@Injectable()
export class ProfilesService {
  private readonly profiles = loadProfiles(
    resolve(process.env.PROFILES_DIR ?? 'profiles'),
  );

  list(): Profile[] {
    return [...this.profiles.values()];
  }

  get(profileId: string): Profile {
    const profile = this.profiles.get(profileId);
    if (!profile) throw new NotFoundException(`Профиль ${profileId} не найден`);
    return profile;
  }
}
