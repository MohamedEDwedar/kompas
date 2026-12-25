import * as Network from 'expo-network';

/** No connection at all (the phone says so). Unknown (the call failing) counts as connected. */
export async function offlineNow(): Promise<boolean> {
  try { const n = await Network.getNetworkStateAsync(); return n.isConnected === false || n.isInternetReachable === false; } catch { return false; }
}
