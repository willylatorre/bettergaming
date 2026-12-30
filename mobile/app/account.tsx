import React,{useState} from 'react';
import {Text,TextInput,Linking} from 'react-native';
import {router} from 'expo-router';
import {ORIGIN} from '../lib/api';
import {useSession} from '../lib/session';
import {Button,ErrorText,Loading,Page,s,colors} from '../components/ui';
export default function Account(){
 const {player,entitlement,busy,nativeEnabled,signIn,signOut}=useSession();
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[working,setWorking]=useState(false);
 async function submit(){setWorking(true);setError('');try{await signIn(email.trim(),password);setPassword('');router.back()}catch(e){setError((e as Error).message)}finally{setWorking(false)}}
 return <Page><Text style={s.title}>{player?'Your account':'Welcome back'}</Text>{busy?<Loading/>:player?<><Text style={s.text}>{player.username||player.email}</Text><Text style={s.label}>Companion access</Text><Text style={s.heading}>{entitlement?.plan??'Unknown'}</Text><Text style={s.muted}>{entitlement?.messageLimit===null?'Unlimited message allowance':entitlement?entitlement.messagesUsed+' / '+entitlement.messageLimit+' messages used':'Access status unavailable'}</Text><Button title="Sign out" onPress={()=>void signOut().catch(e=>setError(e.message))}/></>:nativeEnabled?<><TextInput accessibilityLabel="Email" style={s.input} placeholder="Email" placeholderTextColor={colors.muted} keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail}/><TextInput accessibilityLabel="Password" style={s.input} placeholder="Password" placeholderTextColor={colors.muted} secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword}/><Button title={working?'Signing in…':'Sign in'} disabled={working||!email.trim()||!password} onPress={()=>void submit()}/></>:<><Text style={s.muted}>Native sign-in is not enabled yet. You can still browse the public knowledge catalog.</Text><Button title="Open web companion" onPress={()=>void Linking.openURL(ORIGIN+'/app')}/></>}<ErrorText message={error}/></Page>;
}
