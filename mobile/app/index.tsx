import React,{useEffect,useState} from 'react';
import {Text,TextInput,Pressable,View,Image} from 'react-native';
import {router} from 'expo-router';
import {json} from '../lib/api';
import type {Game} from '../lib/contracts';
import {Button,ErrorText,Loading,Page,s,colors} from '../components/ui';
import {useSession} from '../lib/session';
export default function Games(){
 const [games,setGames]=useState<Game[]>([]),[search,setSearch]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const {player}=useSession();
 async function load(){setLoading(true);setError('');try{setGames(await json<Game[]>('/api/community/games'));}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 const visible=games.filter(g=>(g.title+' '+g.genre).toLowerCase().includes(search.trim().toLowerCase()));
 return <Page><Text style={s.label}>Open knowledge + MCP</Text><Text style={s.title}>Find your next move.</Text><Text style={s.muted}>Browse curated guides, builds and boss strategies. No account required.</Text><Button title={player?'My account':'Sign in'} onPress={()=>router.push('/account')}/><TextInput style={s.input} placeholder="Search games" placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} accessibilityLabel="Search games"/>{loading?<Loading/>:error?<><ErrorText message={error}/><Button title="Try again" onPress={()=>void load()}/></>:visible.length?visible.map(game=><Pressable key={game.id} accessibilityRole="button" onPress={()=>router.push({pathname:'/game/[id]',params:{id:game.id}})} style={s.card}><View style={s.row}>{game.logo?.startsWith('https://')?<Image source={{uri:game.logo}} style={{width:60,height:60,borderRadius:10}}/>:<View style={{width:60,height:60,borderRadius:12,backgroundColor:'#2c3825',alignItems:'center',justifyContent:'center'}}><Text style={{color:colors.accent,fontSize:22,fontWeight:'800'}}>{game.title.slice(0,2).toUpperCase()}</Text></View>}<View style={s.flex}><Text style={s.heading}>{game.title}</Text><Text style={s.muted}>{game.genre||'Game'} · {game.document_count??0} guides</Text></View></View><Text style={s.muted} numberOfLines={2}>{game.description}</Text></Pressable>):<Text style={s.muted}>No matching games.</Text>}</Page>;
}
