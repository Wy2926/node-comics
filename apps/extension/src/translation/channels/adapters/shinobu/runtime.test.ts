import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {emptyPage} from '../../../../reader/model';
import {ShinobuRuntime} from './runtime';
import {parseConfig} from './config';
import * as operations from './operations';
import {createHost} from './host';
import * as engine from './engine';
import {translateText} from './text/execute';
import {openTranslationBindings} from '../../../../comics/repositories/translation-bindings';
import type {Job} from '../../../../types';
import {localHostRequest} from '../../host-client';
import {getDictionary,getLocale,installDictionary} from '../../../../i18n/runtime';
import french from '../../../../i18n/dictionaries/fr.json';
import * as assets from '../../../../storage/local-assets/store';
import {defaultTranslationFont} from '../../../../../../../shared/translation-fonts';
import {decodedImage,transferLocks} from '../../../../../tests/channel-transfer-fixture';
import {admissionLock,executionLock} from './locks';
vi.mock('../../host-client',()=>({localHostRequest:vi.fn(async()=>{})}));
const {entryOperations,readCheckpoint,saveCheckpoint,saveOperation}=operations;

function png(width=900,height=1200){
  const header=new Uint8Array(33);header.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
  const view=new DataView(header.buffer);view.setUint32(16,width);view.setUint32(20,height);
  return new Blob([header],{type:'image/png'});
}
beforeEach(()=>{transferLocks();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();vi.mocked(localHostRequest).mockReset();});
it.each(['zh-Hans','zh-Hant','ja','ko','en','es'])('admits %s without persisting the task token',async language=>{
  const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language,getBlob:async()=>png(1000,13000),onJobs:async()=>{},onChange:()=>{},isCurrent:()=>true},parseConfig({}),defaultTranslationFont(language)!.id,'task-fixture-token');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('long.png',1000,13000),blobKey:'fixture-long-image'}};
  await runtime.manual(target);
  const [record]=await entryOperations(target.entryId);
  expect(record.job.status).toBe('running');
  expect(localHostRequest).toHaveBeenCalledExactlyOnceWith('shinobu',{action:'start',id:record.id,token:'task-fixture-token'});
  expect(JSON.stringify(record)).not.toContain('task-fixture-token');runtime.dispose();
});
it('does not read images, create operations or dispatch automatic/manual work for pending languages',async()=>{
  const getBlob=vi.fn(async()=>undefined),onJobs=vi.fn(async()=>{});
  for(const language of ['fr','ar','unknown']){
    const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language,getBlob,onJobs,onChange:()=>{},isCurrent:()=>true},parseConfig({}),'noto-sans-cjk');
    const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('fixture.png',900,1200),blobKey:'must-not-read'}};
    await runtime.submit([target]);await runtime.refresh();
    await expect(runtime.manual(target)).rejects.toThrow('此语言待支持');
    expect(runtime.hasPending).toBe(false);expect(runtime.waitingIds).toEqual([]);
    expect(runtime.stateFor(target,true)).toMatchObject({kind:'error',retryable:false,message:'此语言待支持，未启动本地翻译。'});
    expect(await entryOperations(target.entryId)).toEqual([]);runtime.dispose();
  }
  expect(getBlob).not.toHaveBeenCalled();expect(onJobs).not.toHaveBeenCalled();expect(localHostRequest).not.toHaveBeenCalled();
});
it('offers resource management before admission, and alongside manual retry for a saved font failure',async()=>{
  const getBlob=vi.fn(async()=>png());
  const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language:'ja',getBlob,onJobs:async()=>{},onChange:()=>{},isCurrent:()=>true},parseConfig({}),'klee-one');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('page.png',900,1200),blobKey:'original'}};
  try{
    await runtime.submit([target]);
    await vi.waitFor(()=>expect(runtime.stateFor(target,true)).toMatchObject({manageResources:true,retryable:false,code:'ASSET_MISSING'}));
    expect(getBlob).not.toHaveBeenCalled();expect(localHostRequest).not.toHaveBeenCalled();
    await runtime.manual(target);
    const [record]=await entryOperations(target.entryId);
    await saveOperation({...record,job:{...record.job,status:'failed',error:{code:'FONT_UNAVAILABLE',message:'font'}}});
    await runtime.restore([target]);
    expect(runtime.stateFor(target,true)).toMatchObject({manageResources:true,retryAction:'translate',code:'FONT_UNAVAILABLE'});
  }finally{runtime.dispose();}
});
it('retries a host startup failure after its automatic window closes and leaves a lost acknowledgement for recovery',async()=>{
  const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language:'zh-Hans',getBlob:async()=>png(),onJobs:async()=>{},onChange:()=>{},isCurrent:()=>true},parseConfig({}),'noto-sans-cjk');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('test.png',900,1200),blobKey:'test'}};
  try{
    vi.mocked(localHostRequest).mockRejectedValueOnce(Error('LOCAL_HOST_UNAVAILABLE')).mockRejectedValueOnce(Error('Lost acknowledgement'));
    await runtime.manual(target);
    expect(runtime.stateFor(target,true)).toMatchObject({kind:'error',code:'LOCAL_HOST_UNAVAILABLE',message:'翻译执行页面无法打开，请重新尝试。'});
    const automatic=new AbortController();
    await runtime.submit([target],()=>!automatic.signal.aborted);
    automatic.abort();
    await runtime.manual(target);
    expect(runtime.stateFor(target,true)?.kind).toBe('translating');expect(localHostRequest).toHaveBeenCalledTimes(2);
  }finally{runtime.dispose();}
});
it('reuses translated text after a render failure only if the prompt still matches',async()=>{
  const scope={key:crypto.randomUUID()},target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('page.png',900,1200),blobKey:'original'}};
  const retry=async(customPrompt:string)=>{
    const config=parseConfig({provider:'llm',baseUrl:'http://model.home/v1',model:'fixture',customPrompt});
    const runtime=new ShinobuRuntime(scope,{language:'en',getBlob:async()=>png(),onJobs:async()=>{},onChange:()=>{},isCurrent:()=>true},config,'comic-relief');
    try{await runtime.manual(target);return (await entryOperations(target.entryId))[0];}finally{runtime.dispose();}
  };
  const first=await retry('Formal tone.'),result={a:'Good morning.'};
  await saveCheckpoint({id:first.job.id,entryId:first.entryId,fingerprint:first.fingerprint,input:{a:'早上好'},state:'succeeded',result,updatedAt:Date.now(),bytes:0});
  await saveOperation({...first,job:{...first.job,status:'failed',phase:'failed'}});
  expect(await readCheckpoint((await retry('Formal tone.')).job.id)).toMatchObject({result});
  expect(await readCheckpoint((await retry('Casual tone.')).job.id)).toBeUndefined();
});
it('retries an invalid reply once across two readers even while the failed host is still cleaning up',async()=>{
  decodedImage();
  const scope={key:crypto.randomUUID()},getBlob=vi.fn(async()=>png());
  const config=parseConfig({provider:'llm',baseUrl:'http://model.home/v1',model:'fixture'});
  const create=()=>new ShinobuRuntime(scope,{language:'en',getBlob,onJobs:async()=>{},onChange:()=>{},isCurrent:()=>true},config,'comic-relief');
  const first=create(),second=create(),target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('page.png',900,1200),blobKey:'original'}};
  const host=await createHost(()=>{});
  vi.mocked(localHostRequest).mockImplementation((_,message)=>host.dispatch(message));
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({choices:[{finish_reason:'stop',message:{content:'{"r0":"Hello"}'}}]}))
    .mockResolvedValueOnce(Response.json({choices:[{finish_reason:'stop',message:{content:'{"r0":"Hello","r1":"Goodbye"}'}}]}));
  vi.stubGlobal('fetch',fetcher);
  vi.spyOn(engine,'runImage').mockImplementation(async(record,source,signal,token)=>{
    await translateText(record,[{id:'region_a',sourceText:'こんにちは'},{id:'region_b',sourceText:'またね'}],signal,token);return source;
  });
  // 宿主已持久化失败，读者此刻能看见重试按钮，但宿主尚未释放执行锁。
  const cleaning=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),releaseInput=operations.releaseInput;
  vi.spyOn(operations,'releaseInput').mockImplementationOnce(async id=>{
    cleaning.resolve();await release.promise;return releaseInput(id);
  });
  try{
    await first.manual(target);await cleaning.promise;
    const [failed]=await entryOperations(target.entryId);
    await Promise.all([first.restore([target]),second.restore([target])]);
    expect(first.stateFor(target,true)).toMatchObject({code:'TEXT_OUTPUT_INVALID',retryable:true});
    const retries=Promise.all([first.manual(target),second.manual(target)]);
    await vi.waitFor(async()=>expect((await navigator.locks.query()).pending?.some(lock=>lock.name===executionLock)).toBe(true));
    expect(getBlob).toHaveBeenCalledOnce();expect(fetcher).toHaveBeenCalledOnce();
    release.resolve();await retries;
    await navigator.locks.request(executionLock,()=>{});
    const [retried]=await entryOperations(target.entryId);
    expect(retried.job.id).not.toBe(failed.job.id);expect(retried.job.status).toBe('succeeded');
    expect(fetcher).toHaveBeenCalledTimes(2);expect(localHostRequest).toHaveBeenCalledTimes(2);
  }finally{
    release.resolve();first.dispose();second.dispose();await navigator.locks.request(executionLock,()=>{});
    await host.dispose();
  }
});
it.each(['automatic','manual'] as const)('cancels %s preparation when its own lifetime ends',async kind=>{
  const admission=Promise.withResolvers<void>();
  vi.stubGlobal('navigator',{locks:{query:async()=>({held:[],pending:[]}),request:async(name:string,options:unknown,callback?:(lock:unknown)=>Promise<unknown>)=>{
    try{return await (typeof options==='function'?options():callback!({}));}
    finally{if(name===admissionLock)admission.resolve();}
  }}});
  vi.spyOn(assets,'assetRecord').mockImplementation(async asset=>({id:asset.sha256,offset:asset.bytes,state:'ready',updatedAt:Date.now()}));
  const automatic=new AbortController();let live=true;
  const getBlob=vi.fn(async()=>{if(kind==='automatic')automatic.abort();else live=false;return png();});
  const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language:'zh-Hans',getBlob,onJobs:async()=>{},onChange:()=>{},isCurrent:()=>live},parseConfig({}),'noto-sans-cjk');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('fixture.png',900,1200),blobKey:'cancel-fixture'}};
  try{
    if(kind==='automatic')await runtime.submit([target],()=>!automatic.signal.aborted);else await runtime.manual(target);
    await admission.promise;
    expect(getBlob).toHaveBeenCalledOnce();expect(localHostRequest).not.toHaveBeenCalled();
    expect(await entryOperations(target.entryId)).toEqual([]);
  }finally{runtime.dispose();}
});
it('publishes only status changes and polls through the caller wait, without its own timer',async()=>{
  vi.stubGlobal('navigator',{locks:{query:async()=>({held:[],pending:[]}),request:async(_name:string,options:unknown,callback?:(lock:unknown)=>Promise<unknown>)=>typeof options==='function'?options():callback!(null)}});
  const onJobs=vi.fn(async()=>{}),onChange=vi.fn(),getBlob=vi.fn(async()=>undefined);
  const runtime=new ShinobuRuntime({key:crypto.randomUUID()},{language:'zh-Hans',getBlob,onJobs,onChange,isCurrent:()=>true},parseConfig({}),'noto-sans-cjk');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('fixture.png',900,1200),blobKey:'unavailable'}};
  await runtime.manual(target);
  expect(onJobs).toHaveBeenCalledTimes(1);expect(onChange).toHaveBeenCalledTimes(1);
  const previousLocale=getLocale(),previousDictionary=getDictionary();
  try{
    installDictionary('fr',french);
    expect(runtime.stateFor(target,true)).toMatchObject({kind:'error',message:french['原图不可用，请恢复所属来源或本地原图缓存。']});
  }finally{installDictionary(previousLocale,previousDictionary);}
  for(let i=0;i<5;i++)await runtime.restore([target]);
  expect(onJobs).toHaveBeenCalledTimes(1);expect(onChange).toHaveBeenCalledTimes(1);expect(getBlob).toHaveBeenCalledTimes(1);
  const [record]=await entryOperations(target.entryId);
  await saveOperation({...record,job:{...record.job,status:'running',phase:'detecting_ocr'}},true);
  await runtime.submit([target]);expect(runtime.hasPending).toBe(true);
  expect(runtime.stateFor(target,true)?.message).toBe('识别漫画文字');
  await saveOperation({...record,job:{...record.job,status:'running',phase:'translating_text'}});
  await runtime.refresh();
  expect(runtime.stateFor(target,true)?.message).toBe('翻译对白');
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  await saveOperation({...record,job:{...record.job,status:'no_text',updated_at:new Date().toISOString()}});
  await vi.advanceTimersByTimeAsync(2000);
  expect(runtime.hasPending).toBe(true);expect(onJobs).toHaveBeenCalledTimes(3);
  const waiting=runtime.wait(new AbortController().signal);
  await vi.advanceTimersByTimeAsync(750);expect(await waiting).toBe(false);
  expect(onJobs).toHaveBeenCalledTimes(4);expect(getBlob).toHaveBeenCalledTimes(1);
  runtime.dispose();
});
it('restores a shared image binding before admission while the reader still holds another channel',async()=>{
  const scope={key:crypto.randomUUID()},hash='a'.repeat(64),job:Job={id:crypto.randomUUID(),image_sha256:hash,mode:'classic',target_language:'zh-Hans',status:'succeeded',phase:'succeeded',created_at:new Date().toISOString(),version:1,quota_pages:0,cache_hit:false,result:{key:'cached',recoverable:false}};
  const database=await openTranslationBindings();
  await new Promise<void>((resolve,reject)=>{const tx=database.transaction('translationBindings','readwrite');tx.objectStore('translationBindings').put({id:JSON.stringify([scope.key,hash]),scope:scope.key,imageSha256:hash,payload:{jobs:[job]},updatedAt:Date.now()});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  const onJobs=vi.fn(async()=>{}),onChange=vi.fn(),getBlob=vi.fn(async()=>undefined);
  const runtime=new ShinobuRuntime(scope,{language:'zh-Hans',getBlob,onJobs,onChange,isCurrent:()=>true},parseConfig({}),'noto-sans-cjk');
  const target={entryId:crypto.randomUUID(),mode:'classic' as const,page:{...emptyPage('same-image.png',900,1200),imageSha256:hash,translationScope:'another-channel',jobs:[]}};
  await runtime.submit([target]);expect(onJobs).toHaveBeenCalledExactlyOnceWith([job]);expect(runtime.hasPending).toBe(false);
  await runtime.submit([target]);expect(onJobs).toHaveBeenCalledTimes(1);expect(getBlob).not.toHaveBeenCalled();runtime.dispose();
  const other=new ShinobuRuntime({key:crypto.randomUUID()},{language:'zh-Hans',getBlob,onJobs,onChange,isCurrent:()=>true},parseConfig({}),'noto-sans-cjk');
  await other.restore([target]);expect(onJobs).toHaveBeenCalledTimes(1);other.dispose();
});
