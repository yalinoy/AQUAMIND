import { StatusBar } from 'expo-status-bar';
import { I18nManager, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useSession } from './src/session';
import { useKits } from './src/store';
import { Dashboard } from './src/ui/Dashboard';
import { AddBoard, Loading, SignIn, Waiting } from './src/ui/Onboard';

I18nManager.allowRTL(false); // הפריסה כבר כתובה מימין לשמאל, בלי היפוך נוסף

function Live() {
  const session = useSession(), kits = useKits();
  if (session.mode !== 'live' || session.store.boardIds === null) return <Loading />;
  if (!session.store.boardIds.length) return <AddBoard uid={session.store.uid} />;
  return kits.length ? <Dashboard /> : <Waiting />;
}
function Root() {
  const session = useSession();
  switch (session.mode) {
    case 'sim': return <Dashboard key="sim" />;
    case 'loading': return <Loading />;
    case 'signedOut': return <SignIn />;
    case 'live': return <Live key={session.store.uid} />;
  }
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <View style={{ flex: 1, direction: 'ltr' }}><Root /></View>
    </SafeAreaProvider>
  );
}
