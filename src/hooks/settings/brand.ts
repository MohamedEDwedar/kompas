import { color } from '@theme';
import { useSession } from '@/state/session';

/** The brand colour of the active theme, read at call time (the tiles take it as a getter). */
export const brand = () => color[useSession.getState().theme].brand;
