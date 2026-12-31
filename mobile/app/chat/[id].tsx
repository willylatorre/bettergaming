import React,{useCallback,useRef,useState,useSyncExternalStore} from 'react';
import {Text,TextInput,View,KeyboardAvoidingView,Platform,ScrollView} from 'react-native';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {randomUUID} from 'expo-crypto';
import {useSession} from '../../lib/session';
import {json,streamChat} from '../../lib/api';
import {chatAllowed,playerGamePath,type GameState} from '../../lib/contracts';
import {createChatLifecycle} from '../../lib/chat-lifecycle';
import {Button,ErrorText,s,colors} from '../../components/ui';
import {SafeAreaView} from 'react-native-safe-area-context';

export default function Chat(){
 const {id}=useLocalSearchParams<{id:string}>(),session=useSession();
 if(!session.token)return <SafeAreaView style={s.screen} edges={['bottom']}><View style={s.page}><Text style={s.label}>Game companion</Text>{session.busy?<Text style={s.muted}>Loading account…</Text>:<Button title="Sign in" onPress={()=>router.push('/account')}/>}</View></SafeAreaView>;
 // New account/game scopes mount a new composer and transcript immediately.
 return <ScopedChat key={session.epoch+':'+id} id={id} token={session.token} session={session}/>;
}
function ScopedChat({id,token,session}:{id:string;token:string;session:ReturnType<typeof useSession>}){
 const {entitlement,refresh,signal}=session;
 const [lifecycle]=useState(()=>createChatLifecycle({
  sessionSignal:signal,newId:randomUUID,refresh,
  read:async signal=>{
   const state=await json<GameState>(playerGamePath(id)+'/state',{token,signal});
   if(state.gameId!==id)throw Error('Unexpected game response.');
   return state;
  },
  stream:(text,requestId,signal,update)=>streamChat(id,token,text,requestId,signal,update),
 }));
 const state=useSyncExternalStore(lifecycle.subscribe,lifecycle.getSnapshot,lifecycle.getSnapshot);
 const {messages,message,draft,tool,busy,loaded,error}=state;
 const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
 // Expo keeps stack screens mounted. Cancel on blur as well as unmount.
 useFocusEffect(useCallback(()=>{void lifecycle.activate();return lifecycle.deactivate;},[lifecycle]));
 const allowed=chatAllowed(entitlement);
 return <SafeAreaView style={s.screen} edges={['bottom']}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView ref={scroll} onContentSizeChange={()=>scroll.current?.scrollToEnd({animated:true})} contentContainerStyle={s.page}><Text style={s.label}>Game companion</Text>{!allowed?<Text style={s.muted}>Companion access is unavailable or your allowance has been used.</Text>:null}{messages.map(m=><View key={m.id} style={[s.card,m.role==='user'&&{backgroundColor:'#293820',marginLeft:30}]}><Text style={s.label}>{m.role==='user'?'You':'BetterGaming'}</Text><Text selectable style={s.text}>{m.content}</Text></View>)}{busy&&<View style={s.card}><Text style={s.label}>{tool?'Checking knowledge':'BetterGaming'}</Text><Text style={s.text}>{draft||'Thinking…'}</Text></View>}<ErrorText message={error}/>{!loaded&&!busy?(error?<Button title="Refresh conversation" onPress={()=>void lifecycle.reload()}/>:<Text style={s.muted}>Loading conversation…</Text>):null}</ScrollView><View style={{padding:14,gap:8,borderTopWidth:1,borderColor:colors.line}}><TextInput accessibilityLabel="Message" style={s.input} placeholder="Ask about your game…" placeholderTextColor={colors.muted} value={message} onChangeText={lifecycle.setMessage} multiline maxLength={12000} editable={!busy&&loaded&&allowed}/>{busy?<Button title="Stop" onPress={()=>void lifecycle.stop()}/>:<Button title="Send" disabled={!loaded||!message.trim()||!allowed} onPress={()=>void lifecycle.send(message)}/>}</View></KeyboardAvoidingView></SafeAreaView>;
}
