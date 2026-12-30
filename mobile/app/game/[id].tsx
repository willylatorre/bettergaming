import React,{useEffect,useState} from 'react';
import {Text,Pressable,View,Linking} from 'react-native';
import {router,useLocalSearchParams} from 'expo-router';
import {json,ORIGIN} from '../../lib/api';
import {gamePath,type GameDetail,type Guide} from '../../lib/contracts';
import {Button,ErrorText,Loading,Page,s,colors} from '../../components/ui';
import {useSession} from '../../lib/session';
export default function Game(){
 const {id}=useLocalSearchParams<{id:string}>(),{player}=useSession();
 const [detail,setDetail]=useState<GameDetail|null>(null),[guide,setGuide]=useState<Guide|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[selected,setSelected]=useState('');
 useEffect(()=>{let alive=true;setLoading(true);setDetail(null);setGuide(null);setSelected('');setError('');json<GameDetail>(gamePath(id)).then(data=>{if(alive)setDetail(data)}).catch(e=>{if(alive)setError(e.message)}).finally(()=>{if(alive)setLoading(false)});return()=>{alive=false}},[id]);
 useEffect(()=>{if(!selected)return;let alive=true;setGuide(null);setError('');json<Guide>(gamePath(id)+'/documents?path='+encodeURIComponent(selected)).then(g=>{if(alive)setGuide(g)}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[id,selected]);
 if(loading)return <Page><Loading/></Page>;
 if(!detail)return <Page><ErrorText message={error}/></Page>;
 return <Page><Text style={s.label}>Community knowledge</Text><Text style={s.title}>{detail.game.title}</Text><Text style={s.muted}>{detail.game.description}</Text><Button title="Chat about this game" onPress={()=>player?router.push({pathname:'/chat/[id]',params:{id}}):router.push('/account')}/><Text style={s.heading}>Knowledge documents</Text>{detail.documents.map(doc=><Pressable accessibilityRole="button" key={doc.path} onPress={()=>setSelected(doc.path)} style={[s.card,selected===doc.path&&{borderColor:colors.accent}]}><Text style={s.text}>{doc.path}</Text><Text style={s.muted}>Revision {doc.revision}</Text></Pressable>)}<ErrorText message={error}/>{selected&&!guide&&!error?<Loading/>:null}{guide&&<View style={s.card}><Text style={s.heading}>{guide.path}</Text><Text style={s.text} selectable>{guide.markdown}</Text>{guide.license&&<Text style={s.muted}>{guide.license} · BetterGaming contributors</Text>}</View>}<Button title="Open full guide on web" onPress={()=>void Linking.openURL(ORIGIN+'/games/'+encodeURIComponent(id)+(selected?'#doc='+encodeURIComponent(selected):''))}/></Page>;
}
