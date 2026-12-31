// Project a rotating spice spiral onto the photograph. Every position is a
// function of scroll distance so reverse scrolling retraces the same path.
const tau = Math.PI * 2
function ease(a:number,b:number,x:number){
  const u=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return u*u*(3-2*u)
}

export function spiceFrame(t:number, count:number){
  const gather=ease(2.24,3.35,t)
  return Array.from({length:count},(_,i)=>{
    const phase=i*2.39996
    const start=(i*37%101)/101
    const angle=phase+t*(2.5+start*.7)
    const radius=(.29+start*.29)*(1-gather)+Math.sqrt(start)*.284*gather
    const z=radius*Math.sin(angle)
    const scale=1.8/(1.8-z)
    return {i,z,angle,scale,x:radius*Math.cos(angle)*scale,
      y:((Math.sin(phase*3+t*2)*.48-.08)*(1-gather)+gather*(.035+z*.32))*scale}
  }).sort((a,b)=>a.z-b.z)
}

export function drawSpices(canvas:HTMLCanvasElement,t:number){
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const density=Math.min(1.6,devicePixelRatio,1440/Math.max(w,h))
  const width=Math.round(w*density),height=Math.round(h*density)
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  ctx.setTransform(1,0,0,1,0,0)
  ctx.clearRect(0,0,width,height)
  const size=Math.min(width,height)
  ctx.setTransform(size,0,0,size,width*.53,height*.51)
  const bowl=ease(2.28,2.94,t)*(1-ease(3.43,3.94,t))
  const fire=ease(.32,.85,t)*(1-ease(1.05,1.66,t))
  const steam=ease(2.8,3.6,t)
  const visibility=1-ease(1.32,1.94,t)+ease(2.06,2.69,t)-ease(3.46,3.91,t)
  if(fire||steam){
    ctx.save()
    ctx.globalCompositeOperation='screen'
    for(let i=0;i<18;i++){
      const x=Math.sin(i*42)*.29,base=fire?.48:.03
      const wave=Math.sin(t*9+i)*.09
      const plume=ctx.createLinearGradient(0,base,0,base-.5)
      plume.addColorStop(0,fire?'#e34205':'#fff4d8')
      plume.addColorStop(.45,fire?'#ff9b22':'#fffaf5')
      plume.addColorStop(1,'transparent')
      ctx.globalAlpha=fire*.22+steam*.048
      ctx.fillStyle=plume
      ctx.beginPath()
      ctx.moveTo(x-.045,base)
      ctx.bezierCurveTo(x+wave,base-.19,x-wave,base-.3,x+wave,base-.52)
      ctx.bezierCurveTo(x-wave+.05,base-.31,x+wave+.04,base-.22,x+.045,base)
      ctx.fill()
    }
    ctx.restore()
  }
  if(bowl){
    ctx.save()
    ctx.globalAlpha=bowl
    const copper=ctx.createLinearGradient(-.33,0,.33,0)
    ;['#421606','#ba5323','#ffc98a','#af4820','#63240e','#eb914d','#55200d'].forEach((c,i)=>copper.addColorStop(i/6,c))
    ctx.fillStyle=copper
    ctx.beginPath()
    ctx.moveTo(-.33,.034)
    ctx.bezierCurveTo(-.32,.37,.32,.37,.33,.034)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(0,.034,.32,.114,0,0,tau)
    const curry=ctx.createRadialGradient(-.12,.05,.01,0,.03,.32)
    curry.addColorStop(0,'#ffb84a')
    curry.addColorStop(.66,'#ce480b')
    curry.addColorStop(1,'#752003')
    ctx.fillStyle=curry
    ctx.fill()
    ctx.lineWidth=.014
    ctx.strokeStyle=copper
    ctx.stroke()
    ctx.restore()
  }
  if(!visibility)return
  for(const p of spiceFrame(t,w<600?54:88)){
    ctx.save()
    ctx.translate(p.x,p.y)
    ctx.rotate(p.angle*1.6)
    const r=(p.i%4===0?.016:.006)*p.scale
    ctx.scale(r,r)
    ctx.globalAlpha=visibility*(.68+p.z*.5)
    const pod=p.i%4===0
    const pigment=ctx.createRadialGradient(-.33,-.28,.05,0,0,1)
    pigment.addColorStop(0,pod?'#e7d48e':'#ffce67')
    pigment.addColorStop(1,pod?'#5e642e':'#993100')
    ctx.fillStyle=pigment
    ctx.beginPath()
    ctx.ellipse(0,0,1,pod?.46:.8,0,0,tau)
    ctx.fill()
    if(pod){
      ctx.strokeStyle='#55310d99'
      ctx.lineWidth=.08
      ctx.beginPath()
      ctx.moveTo(-1,0)
      ctx.quadraticCurveTo(0,.25,1,0)
      ctx.stroke()
    }
    ctx.restore()
  }
}
