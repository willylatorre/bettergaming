import React from 'react';
import {Stack} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import {SessionProvider} from '../lib/session';
import {colors} from '../components/ui';
export default function Layout(){return <SessionProvider><StatusBar style="light"/><Stack screenOptions={{headerStyle:{backgroundColor:colors.bg},headerTintColor:colors.text,contentStyle:{backgroundColor:colors.bg},headerShadowVisible:false}}><Stack.Screen name="index" options={{title:'BetterGaming'}}/><Stack.Screen name="game/[id]" options={{title:'Game knowledge'}}/><Stack.Screen name="chat/[id]" options={{title:'Companion'}}/><Stack.Screen name="account" options={{title:'Account'}}/></Stack></SessionProvider>;}
