import {readCheckpoint,saveCheckpoint,type LocalOperation,type TextCheckpoint} from '../operations';
import {translationInput,TextError,type RegionTexts,type TextRegion} from './protocol';
import {googleTranslate} from './google';
import {llmTranslate} from './llm';
export async function translateText(operation:LocalOperation,regions:readonly TextRegion[],signal:AbortSignal,token:string){
  const input=translationInput(regions);
  if(!Object.keys(input).length)return input;
  const checkpoint=await readCheckpoint(operation.job.id);
  if(checkpoint){
    if(checkpoint.updatedAt<Date.now()-86400000||checkpoint.fingerprint!==operation.fingerprint||JSON.stringify(checkpoint.input)!==JSON.stringify(input))throw new TextError('TEXT_CHECKPOINT_MISMATCH');
    if(checkpoint.state==='sending')throw new TextError('TEXT_OUTCOME_UNKNOWN');
    return checkpoint.result;
  }
  signal.throwIfAborted();
  const sending:TextCheckpoint={id:operation.job.id,entryId:operation.entryId,fingerprint:operation.fingerprint,input,state:'sending',updatedAt:Date.now(),bytes:0};
  await saveCheckpoint(sending);
  signal.throwIfAborted();
  const {config,job}=operation;
  let result:RegionTexts;
  if(config.provider==='google')result=await googleTranslate(input,job.target_language,signal);
  else{
    // 长编号保留给排版和检查点。模型只抄短编号；空白区域留在本地，不要求模型补空项。
    const ids=Object.keys(input).filter(id=>input[id].trim());
    result={...input};
    if(ids.length){
      const dialogue=Object.fromEntries(ids.map((id,i)=>['r'+i,input[id]]));
      const translated=await llmTranslate(config,dialogue,job.target_language,token,signal);
      ids.forEach((id,i)=>{result[id]=translated['r'+i];});
    }
  }
  await saveCheckpoint({...sending,state:'succeeded',result});
  return result;
}
