import {z} from 'zod'
export const sections=['story','signature','chef','gallery','menu','reviews','events','delivery','faq','visit'] as const
const id=z.string().max(80)
const copy=z.string().trim().max(800)
const localised=z.object({pl:copy,en:copy})
export const editionSchema=z.object({
 order:z.array(z.enum(sections)).length(sections.length).refine(a=>new Set(a).size===sections.length).default([...sections]),
 hidden:z.array(z.enum(sections)).max(10).default([]),
 dishes:z.array(id).max(10).default([]),gallery:z.array(id).max(12).default([]),
 art:z.record(id,id).default({}),text:z.record(id,localised).default({}),
 regions:z.record(id,z.array(id).max(10)).default({}),
 film:z.string().regex(/^$|^\/videos\/[a-zA-Z0-9_-]+\.(mp4|webm)$/).default(''),
 motion:z.boolean().default(true)
})
export type Edition=z.infer<typeof editionSchema>
export function edition(v:unknown){
 // Keep existing owner copy, images and hidden sections when upgrading a saved layout.
 if(v && typeof v==='object' && 'order' in v && Array.isArray(v.order) && v.order.includes('regions')){
   const hidden='hidden' in v && Array.isArray(v.hidden)?v.hidden.filter(k=>sections.includes(k)):[]
   v={...v,order:[...sections],hidden}
 }
 const result=editionSchema.safeParse(v);return result.success?result.data:editionSchema.parse({})}
export const scenes=[
 ['Delhi Delicious','Delhi Delicious','Indyjskie smaki w Ząbkach. Zacznij od aromatycznego biryani.','Indian cooking in Ząbki. Start with a spoonful of fragrant biryani.','chicken_biryani'],
 ['W sercu tandooru.','Into the fire.','Naan nabiera koloru na ścianach glinianego pieca.','Naan blisters against the hot clay of the tandoor.','chef_craft'],
 ['Deepak Kumar','Deepak Kumar','Szef kuchni • Delhi Delicious','Head chef • Delhi Delicious','deepak-chef'],
 ['Masło i przyprawy.','Butter and spice.','Kawałki kurczaka w aksamitnym sosie pomidorowym.','Tender chicken in a silky tomato sauce.','philosophy_curry'],
 ['Do wspólnego stołu.','To your table.','Chicken Makhani i ciepły naan. Zacznij od pierwszego kęsa.','Chicken Makhani and warm naan. Tear, dip and share.','butter_chicken']
]
export const regions=[
 {name:'Punjab',x:82,y:65,re:/makhani|butter chicken|tikka|tandoori/i},
 {name:'Delhi',x:99,y:91,re:/chaat|samosa|chole|chicken makhani/i},
 {name:'Hyderabad',x:116,y:204,re:/biryani/i},
 {name:'South India',x:102,y:257,re:/madras|kerala|dosa|chettinad|malabar/i},
 {name:'Rajasthan',x:53,y:114,re:/laal maas|lal maas|rajasthan|gatte/i}
]
export function regionMatches(index:number,items:{name_en:string;id:string}[],config:Edition){
 const region=regions[index],ids=config.regions[region.name]
 return items.filter(d=>ids?.length?ids.includes(d.id):region.re.test(d.name_en)).map(d=>d.id)
}
export function cravingMatches(i:number,d:{name_en:string;is_vegetarian?:boolean|null;is_vegan?:boolean|null;spiciness?:number|null}){
 return [Number(d.spiciness)>0||/vindaloo|madras|chilli/i.test(d.name_en),/makhani|butter chicken|korma|malai/i.test(d.name_en),!!(d.is_vegetarian||d.is_vegan),/biryani|rice|pulao/i.test(d.name_en),/tandoor|tikka(?! masala)|kebab|sizzler/i.test(d.name_en),/naan|biryani|platter|family|sizzler/i.test(d.name_en)][i]
}
