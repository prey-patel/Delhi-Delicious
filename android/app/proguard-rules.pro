# Keep Capacitor plugin classes, annotations, and native service bridges intact under R8
-keep class pl.delhidelicious.admin.** { *; }
-keepclassmembers class pl.delhidelicious.admin.** { *; }
-keepattributes *Annotation*
