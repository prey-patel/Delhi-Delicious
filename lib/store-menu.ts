import 'server-only';
import {dishNotes} from './menu-copy';
import {getPublicMenuData,type PublicMenuItem} from '@/lib/supabase/menu';

const photos:Record<string,string>={
 'Chicken Makhani':'butter_chicken','Chicken Biryani':'chicken_biryani',
 'Dal Makhani':'dal_makhani','Garlic Naan':'garlic_naan'
};
export async function getStoreMenu(){
 let {categories,items}=await getPublicMenuData();
 const preview=process.env.NODE_ENV==='development' && !categories.length && !items.length;
 if(preview){
   const data=(await import('./menu-preview.json')).default;
   categories=data.categories.map(({slug,pl,en},i)=>({id:slug,slug,name_pl:pl,name_en:en,display_order:i}));
   items=data.items.map(([slug,name,pl,price,special,desc,eng],i)=>({
     id:'preview-'+i,category_id:String(slug),name_pl:String(pl),name_en:String(name),price:Number(price),
     description_en:String(eng),description_pl:String(desc),is_chef_special:Boolean(special),is_popular:false,is_new:false,
     is_available:true,image_url:null,signed_image_url:null,spiciness:0,allergens:[],display_order:i,
     is_vegetarian:slug==='vegetarian',is_vegan:false,is_gluten_free:false
   }));
 }
 const available:PublicMenuItem[]=items.filter(i=>i.is_available && categories.some(c=>c.id===i.category_id)).map(i=>({
   ...i,description_pl:i.description_pl||dishNotes(i.name_en).pl,description_en:i.description_en||dishNotes(i.name_en).en,
   signed_image_url:i.signed_image_url || (i.name_en==='Lamb Leg'?'/images/lamb-leg.avif':i.name_en==='Mix Sizzler'?'/images/mixed-sizzler.avif':null) || (photos[i.name_en]?'/images/'+photos[i.name_en]+'.webp':null)
 }));
 return {categories,items:available,preview};
}