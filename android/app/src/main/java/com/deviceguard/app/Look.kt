package com.deviceguard.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

/** Colours and shapes shared by every screen. The D shape of the logo is kept for the main action. */
val Brand = Color(0xFF0B5D57)
val BrandDark = Color(0xFF0C3330)
val Ink = Color(0xFF14211F)
val Mute = Color(0xFF5C6966)
val Ground = Color(0xFFEEF1EF)
val Bad = Color(0xFFA83A1C)
val DShape = RoundedCornerShape(topStart = 6.dp, bottomStart = 6.dp, topEnd = 40.dp, bottomEnd = 40.dp)

@Composable
fun GuardTheme(content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = lightColorScheme(primary = Brand, background = Ground, surface = Color.White, onBackground = Ink, onSurface = Ink, error = Bad, outline = Color(0xFF7C8A85)),
    shapes = Shapes(extraSmall = RoundedCornerShape(5.dp), medium = RoundedCornerShape(8.dp)), content = content,
)

@Composable
fun MainButton(text: String, enabled: Boolean = true, modifier: Modifier = Modifier, onClick: () -> Unit) =
    Button(onClick, modifier.heightIn(min = 48.dp), enabled, shape = DShape, contentPadding = PaddingValues(start = 20.dp, end = 28.dp)) { Text(text) }

@Composable
fun Mark(white: Boolean, modifier: Modifier = Modifier) = Image(painterResource(if (white) R.drawable.mark_white else R.drawable.mark), null, modifier)
