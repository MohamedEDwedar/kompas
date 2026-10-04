import type { ComponentType } from 'react';
import { JumboHost } from './providers/jumbo/Host';

// The UI hosts a source needs mounted at the app root (a host renders nothing where it cannot run, e.g. on web).
export const HOSTS: Record<string, ComponentType> = { jumbo: JumboHost };
