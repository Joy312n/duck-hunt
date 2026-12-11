import React, { useEffect, useState } from 'react';
import PCGame from './pages/PCGame';
import MobileController from './pages/MobileController';

function resolveRoute() {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  if (path.startsWith('/controller') || params.has('session')) {
    return 'controller';
  }
  return 'pc';
}

export default function App() {
  const [route, setRoute] = useState(resolveRoute);

  useEffect(() => {
    const onPopState = () => setRoute(resolveRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextRoute) => {
    const targetPath = nextRoute === 'controller' ? '/controller' : '/';
    window.history.pushState({}, '', targetPath);
    setRoute(nextRoute);
  };

  if (route === 'controller') {
    return <MobileController onSwitchToPC={() => navigate('pc')} />;
  }

  return <PCGame onSwitchToMobile={() => navigate('controller')} />;
}
