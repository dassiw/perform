import { router } from 'expo-router';
import React from 'react';
import { FeedScreen } from '../../screens/FeedScreen';

export default function HomeFeedRoute() {
  return <FeedScreen onStartFocusNow={() => router.navigate('/camera')} />;
}
