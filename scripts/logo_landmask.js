const vm=require('vm'),fs0=require('fs');vm.runInThisContext(fs0.readFileSync('/home/claude/libs/d3-7.9.0/package/dist/d3.min.js','utf8'));vm.runInThisContext(fs0.readFileSync('/home/claude/libs/topojson-3.0.2/package/dist/topojson.min.js','utf8'));const topo=topojson;
const fs=require('fs');const w=JSON.parse(fs.readFileSync('/home/claude/app/world.json'));
const land=topo.merge(w,w.objects.countries.geometries.filter(g=>g.id!=='010'));
const [N,cx,cy,r,rot0,rot1]=process.argv.slice(2).map(Number);
const p=d3.geoOrthographic().rotate([rot0,rot1]).scale(r).translate([cx,cy]).clipAngle(90);
const out=[];for(let j=0;j<N;j++)for(let i=0;i<N;i++){const x=i+.5,y=j+.5;if(Math.hypot(x-cx,y-cy)>r)continue;const ll=p.invert([x,y]);if(ll&&d3.geoContains(land,ll))out.push([i,j])}
console.log(JSON.stringify(out));
