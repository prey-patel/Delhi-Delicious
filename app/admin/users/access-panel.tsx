'use client';
import {useState,useTransition} from 'react';
import {useLocale} from 'next-intl';
import {useRouter} from 'next/navigation';
import {capabilities} from '@/lib/auth/roles';
import {changeAccess} from './access-actions';

type Person={id:string;full_name:string;role:string;is_active:boolean};
type Role={id:string;title:string;permissions:string[];updated_at:string};
type Grant={user_id:string;role_id:string;expires_at:string|null};
type Log={id:number;actor:string;subject:string;event:string;occurred_at:string;details:{role?:string;title?:string}};
export default function AccessPanel({users,roles,grants,logs}:{users:Person[];roles:Role[];grants:Grant[];logs:Log[]}) {
  const pl=useLocale()==='pl';
  const t=(en:string,pol:string)=>pl?pol:en;
  const [message,setMessage]=useState('');
  const [busy,run]=useTransition();
  const router=useRouter();
  const employee=(id:string)=>users.find(u=>u.id===id)?.full_name||id;
  const name=(id:string)=>roles.find(r=>r.id===id)?.title||id;
  const date=(iso:string)=>new Date(iso).toLocaleString(pl?'pl-PL':'en-GB',{timeZone:'Europe/Warsaw'});
  function save(data:object){
    setMessage('');
    run(async()=>{
      try{
        if(await changeAccess(data)){
          setMessage(t('Access updated','Zapisano uprawnienia'));
          router.refresh();return;
        }
      } catch {}
      setMessage(t('Could not save. Check the name, employee and expiry.','Nie zapisano. Sprawdź nazwę, pracownika i termin.'));
    });
  }
  const btn='bg-[#983909] text-white rounded-lg px-4 py-2 disabled:opacity-50';
  const field='border rounded-lg p-2 min-w-0 max-w-full';
  return <section className="space-y-5 mt-10">
    <h2 className="text-2xl">{t('Roles & permissions','Role i uprawnienia')}</h2>
    <p>{t('Owners always have full control. Extra roles add access. Changing the primary role or disabling an account clears its extra roles.',
    'Właściciel ma pełny dostęp. Dodatkowe role rozszerzają dostęp. Zmiana głównej roli lub wyłączenie konta usuwa dodatkowe role.')}</p>
    <p role="status">{message}</p>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {[...roles,{id:'',title:t('Create a role','Utwórz rolę'),updated_at:'',permissions:[]}].map(r=>
        <details key={r.id+r.updated_at} className="rounded-xl border bg-white p-4">
          <summary className="cursor-pointer font-semibold">{r.title} · {r.permissions.length} / {Object.keys(capabilities).length}</summary>
          <form className="space-y-4 mt-4" onSubmit={e=>{
            e.preventDefault();const f=new FormData(e.currentTarget);
            save({kind:r.id?'edit':'create',id:r.id,title:f.get('title')||r.title,permissions:f.getAll('permission')});
          }}>
            {!r.id&&<input className={field} required maxLength={48} name="title" placeholder={t('Role name','Nazwa roli')}/>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(capabilities).map(([key,label])=><label key={key} className="flex items-center gap-2">
                <input type="checkbox" className="accent-orange-800 size-5" name="permission" value={key} defaultChecked={r.permissions.includes(key)}/>{label[pl?1:0]}
              </label>)}
            </div>
            <button className={btn}>{t('Save permissions','Zapisz uprawnienia')}</button>
            {r.id.length===36&&<button type="button" className="ml-4" onClick={()=>confirm(t('Remove role and all its assignments?','Usunąć rolę i wszystkie przypisania?'))&&save({kind:'remove',id:r.id})}>{t('Delete role','Usuń rolę')}</button>}
          </form>
        </details>)}
      <h3 className="pt-4 text-xl">{t('Extra roles & shift cover','Dodatkowe role i zastępstwa')}</h3>
      <form className="flex flex-wrap gap-3" onSubmit={e=>{
        e.preventDefault();const f=new FormData(e.currentTarget);const hours=Number(f.get('hours'));
        save({kind:'grant',id:f.get('id'),target:f.get('target'),expires:hours?new Date(Date.now()+hours*3600000).toISOString():undefined});
      }}>
        <select className={field} required name="target" aria-label={t('Employee','Pracownik')}><option value="">{t('Employee','Pracownik')}</option>
          {users.filter(u=>u.is_active&&u.role!=='owner').map(u=><option key={u.id} value={u.id}>{u.full_name} · {u.role}</option>)}</select>
        <select className={field} required name="id" aria-label={t('Role','Rola')}><option value="">{t('Role','Rola')}</option>
          {roles.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select>
        <select className={field} name="hours" aria-label={t('Duration','Czas')}>
          {[1,4,8,12,24].map(h=><option key={h} value={h}>{h} h</option>)}<option value="0">{t('Until revoked','Bezterminowo')}</option></select>
        <button className={btn}>{t('Assign role','Przypisz rolę')}</button>
      </form>
      {grants.map(g=><div key={g.user_id+g.role_id} className="py-2 border-b flex flex-wrap gap-3 justify-between">
        <span>{employee(g.user_id)} · {name(g.role_id)} · {g.expires_at?date(g.expires_at)+' (Warsaw)':t('Permanent','Bezterminowo')}</span>
        <button onClick={()=>save({kind:'revoke',id:g.role_id,target:g.user_id})}>{t('Revoke','Cofnij')}</button>
      </div>)}
    </fieldset>
    <details><summary className="cursor-pointer font-semibold">{t('Recent activity','Ostatnia aktywność')}</summary>
      {logs.map(l=><p className="py-2 border-b text-sm break-words" key={l.id}>{date(l.occurred_at)} · {employee(l.actor)} · {l.event} · {employee(l.subject)} {l.details.title||name(l.details.role||'')}</p>)}
    </details>
  </section>;
}
